'use strict';
const crypto = require('crypto');

const ENDPOINT = 'https://open-api.affiliate.shopee.com.br/graphql';

// Assinatura oficial: SHA256(AppId + Timestamp + Payload + Secret)
function sign(appId, timestamp, payload, secret) {
  return crypto.createHash('sha256')
    .update(String(appId) + String(timestamp) + payload + String(secret), 'utf8')
    .digest('hex');
}

async function graphql(query, env = process.env, fetchFn = fetch) {
  const appId = env.SHOPEE_APP_ID;
  const secret = env.SHOPEE_APP_SECRET;
  const payload = JSON.stringify({ query });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = sign(appId, timestamp, payload, secret);
  const res = await fetchFn(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`,
    },
    body: payload,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || (json.errors && json.errors.length)) {
    const msg = (json.errors && json.errors[0] && json.errors[0].message) || `HTTP ${res.status}`;
    throw new Error(`Shopee API: ${msg}`);
  }
  return json.data || {};
}

// Conversões (pedidos) do período. Janela máxima da API: ~90 dias.
async function fetchConversions(startSec, endSec, env = process.env, fetchFn = fetch) {
  const nodes = [];
  let scrollId = '';
  for (let page = 0; page < 50; page++) {
    const query = `{
      conversionReport(purchaseTimeStart: ${startSec}, purchaseTimeEnd: ${endSec}, scrollId: ${JSON.stringify(scrollId)}, limit: 500) {
        nodes {
          purchaseTime
          clickTime
          conversionId
          totalCommission
          sellerCommission
          shopeeCommissionCapped
          buyerType
          device
          utmContent
          orders {
            orderId
            orderStatus
            items {
              itemId
              itemName
              shopName
              itemPrice
              actualAmount
              qty
              itemTotalCommission
              attributionType
            }
          }
        }
        pageInfo { limit hasNextPage scrollId }
      }
    }`;
    const data = await graphql(query, env, fetchFn);
    const report = data.conversionReport || {};
    for (const n of report.nodes || []) nodes.push(n);
    const info = report.pageInfo || {};
    if (!info.hasNextPage || !info.scrollId) break;
    scrollId = info.scrollId; // válido por ~30s: usar imediatamente
  }
  return nodes;
}

// Comissão atual de um produto anunciado (productOfferV2 por itemId).
async function fetchProductOffer(itemId, env = process.env, fetchFn = fetch) {
  const query = `{
    productOfferV2(itemId: ${Number(itemId)}, page: 1, limit: 1) {
      nodes {
        itemId
        productName
        imageUrl
        priceMin
        priceMax
        commissionRate
        sellerCommissionRate
        shopeeCommissionRate
        commission
        shopId
        shopName
      }
      pageInfo { page limit hasNextPage }
    }
  }`;
  const data = await graphql(query, env, fetchFn);
  const nodes = (data.productOfferV2 && data.productOfferV2.nodes) || [];
  return nodes[0] || null;
}

// Ofertas em alta da Shopee (mais vendidos / maior comissão) pra aba Espião.
async function fetchTopOffers(keyword, env = process.env, fetchFn = fetch) {
  const kw = keyword ? `keyword: ${JSON.stringify(keyword)}, ` : '';
  const query = `{
    productOfferV2(${kw}page: 1, limit: 20, sortType: 2) {
      nodes { itemId productName imageUrl priceMin priceMax commissionRate commission shopName }
      pageInfo { page limit hasNextPage }
    }
  }`;
  const data = await graphql(query, env, fetchFn);
  return (data.productOfferV2 && data.productOfferV2.nodes) || [];
}

// Gera link curto de afiliado PELA API da Shopee, com os Sub IDs embutidos
// no link no ato da geração (mutation generateShortLink). Colar utm_content
// num link curto s.shopee já encurtado NÃO marca Sub ID no relatório de
// cliques da Shopee (comprovado em 26-28/12/2026: 0 cliques marcados dos
// links da dash, 134 sem Sub ID) — o Sub ID precisa nascer dentro do link.
async function generateShortLink(originUrl, subIds, env = process.env, fetchFn = fetch) {
  const subs = (subIds || []).map((x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean).slice(0, 5);
  if (!subs.length) throw new Error('Shopee API: Sub ID vazio para gerar link');
  const origin = stripTrackingParams(originUrl);
  const query = `mutation { generateShortLink(input: { originUrl: ${JSON.stringify(origin)}, subIds: ${JSON.stringify(subs)} }) { shortLink } }`;
  const data = await graphql(query, env, fetchFn);
  const shortLink = data && data.generateShortLink && data.generateShortLink.shortLink;
  if (!shortLink || !/^https:\/\/[^/]*shopee\.com\.br\//.test(shortLink)) {
    throw new Error('Shopee API: generateShortLink não devolveu link válido');
  }
  return shortLink;
}

// Remove parâmetros de rastreio de um link colado: a originUrl enviada à API
// deve ser a página do produto limpa, sem utm_content de outro afiliado/dash.
function stripTrackingParams(raw) {
  const u = new URL(String(raw || '').trim());
  for (const k of [...u.searchParams.keys()]) {
    if (/^(utm_|sp_atk|smtt|uls_trackid|__mobile__)/.test(k)) u.searchParams.delete(k);
  }
  return u.toString();
}

// Resolve um link (curto s.shopee ou longo) até a URL canônica do produto
// https://shopee.com.br/product/<shopId>/<itemId>, que é a originUrl aceita
// pela mutation. Devolve { originUrl, shopId, itemId } ou null.
async function resolveOriginUrl(raw, fetchFn = fetch) {
  const clean = stripTrackingParams(raw);
  const direct = productUrlFrom(clean);
  if (direct) return direct;
  const res = await fetchFn(clean, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0' } });
  const fromFinal = productUrlFrom(res.url || '');
  if (fromFinal) return fromFinal;
  const html = await res.text().catch(() => '');
  const m = html.match(/\/(?:product\/(\d+)\/|opaanlp\/(\d+)\/|i\.(\d+)\.)(\d+)/);
  if (m) {
    const shopId = m[1] || m[2] || m[3];
    return { originUrl: `https://shopee.com.br/product/${shopId}/${m[4]}`, shopId: Number(shopId), itemId: Number(m[4]) };
  }
  return null;
}
function productUrlFrom(url) {
  const m = String(url || '').match(/\/(?:product\/(\d+)\/|opaanlp\/(\d+)\/|i\.(\d+)\.)(\d+)/);
  if (!m) return null;
  const shopId = m[1] || m[2] || m[3];
  return { originUrl: `https://shopee.com.br/product/${shopId}/${m[4]}`, shopId: Number(shopId), itemId: Number(m[4]) };
}

module.exports = { sign, graphql, fetchConversions, fetchProductOffer, fetchTopOffers, generateShortLink, resolveOriginUrl, stripTrackingParams, productUrlFrom, ENDPOINT };
