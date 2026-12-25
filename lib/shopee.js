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

async function fetchSchemaFields(env = process.env, fetchFn = fetch) {
  const q = `{ a: __type(name: "ConversionReportOrder") { fields { name } } b: __type(name: "ConversionReportOrderItem") { fields { name } } c: __type(name: "ConversionReport") { fields { name } } }`;
  return graphql(q, env, fetchFn);
}
module.exports = { sign, graphql, fetchConversions, fetchProductOffer, fetchTopOffers, fetchSchemaFields, ENDPOINT };
