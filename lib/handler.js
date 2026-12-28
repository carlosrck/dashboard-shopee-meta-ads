'use strict';
const fs = require('fs');
const path = require('path');
const { fetchConversions, fetchProductOffer, generateShortLink, resolveOriginUrl } = require('./shopee');
const { subIdList } = require('./subid');
const { fetchDailySpend, fetchCampaignBudgets, fetchAdLinks } = require('./meta');
const { buildDashboard } = require('./aggregate');
const { demoData } = require('./demo');
const { notifyAll } = require('./push');

function loadConfig() {
  let base = { campaigns: [] };
  try { base = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config.json'), 'utf8')); } catch {}
  try {
    const extra = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'campaigns.json'), 'utf8'));
    const names = new Set((base.campaigns || []).map((c) => c.name.toLowerCase()));
    for (const c of extra.campaigns || []) if (!names.has(String(c.name || '').toLowerCase())) base.campaigns.push(c);
  } catch {}
  return base;
}
function missingKeys(env) {
  return ['SHOPEE_APP_ID', 'SHOPEE_APP_SECRET', 'META_ACCESS_TOKEN', 'META_AD_ACCOUNT_ID']
    .filter((k) => !env[k]);
}
function isoDay(d) { return d.toISOString().slice(0, 10); }

let cache = { at: 0, data: null };
const shortLinkCache = new Map(); // subIds|originUrl -> Promise<shortLink> (link da API é estável)
const imgCacheGlobal = {};
const lastCommission = {};
async function alertCommissionChange(camp, env) {
  if (!camp.offer) return;
  const rate = parseFloat(camp.offer.commissionRate);
  const key = camp.metaCampaignId || camp.name;
  const prev = lastCommission[key];
  lastCommission[key] = rate;
  if (prev === undefined || prev === rate) return;
  notifyAll('⚠️ Comissão mudou', `${camp.name}: ${(prev * 100).toFixed(1).replace('.', ',')}% → ${(rate * 100).toFixed(1).replace('.', ',')}% · R$ ${parseFloat(camp.offer.commission).toFixed(2).replace('.', ',')} por venda`);
  if (!env.RESEND_API_KEY) return;
  const to = env.ALERT_EMAIL || 'carlosrck@gmail.com';
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'AfiliadoDash <onboarding@resend.dev>', to: [to],
        subject: `⚠️ Comissão mudou: ${camp.name} ${(prev * 100).toFixed(1)}% → ${(rate * 100).toFixed(1)}%`,
        text: `Carlos, a comissão do produto anunciado na campanha "${camp.name}" mudou de ${(prev * 100).toFixed(1)}% para ${(rate * 100).toFixed(1)}% (R$ ${parseFloat(camp.offer.commission).toFixed(2).replace('.', ',')} por venda). Produto: ${camp.offer.productName || ''}. Confira no dashboard: https://dashboard-shopee-meta-ads.onrender.com`,
      }),
    });
  } catch {}
}
async function getDashboard(env = process.env, days = 30) {
  if (cache.data && Date.now() - cache.at < 5 * 60 * 1000) return cache.data;
  const missing = missingKeys(env);
  const config = loadConfig();
  if (missing.length) {
    const demo = demoData();
    return { mode: 'demo', missing, generatedAt: new Date().toISOString(), warnings: [], ...buildDashboard({ ...demo, config }) };
  }
  const end = new Date();
  const start = new Date(Date.now() - Math.min(days, 89) * 86400000);
  const warnings = [];
  let conversions = [], metaRows = [], offers = {}, budgets = {}, adLinks = {};
  const [convR, metaR] = await Promise.allSettled([
    fetchConversions(Math.floor(start.getTime() / 1000), Math.floor(end.getTime() / 1000), env),
    (async () => {
      const rows = await fetchDailySpend(isoDay(start), isoDay(end), env);
      const [b, a] = await Promise.all([fetchCampaignBudgets(env).catch(() => ({})), fetchAdLinks(env).catch(() => ({}))]);
      return { rows, b, a };
    })(),
  ]);
  if (convR.status === 'fulfilled') conversions = convR.value; else warnings.push(convR.reason.message);
  if (metaR.status === 'fulfilled') { metaRows = metaR.value.rows; budgets = metaR.value.b; adLinks = metaR.value.a; } else warnings.push(metaR.reason.message);
  for (const c of config.campaigns || []) {
    if (!c.advertisedItemId) continue;
    try { const o = await fetchProductOffer(c.advertisedItemId, env); if (o) offers[c.advertisedItemId] = o; }
    catch (e) { warnings.push('Comissão atual: ' + e.message); }
  }
  const dash = buildDashboard({ conversions, metaRows, config, offers, budgets, adLinks });
  // Comissão atual automática: resolve o link do anúncio até o item Shopee.
  for (const camp of dash.campaigns || []) {
    if (camp.offer || !camp.adLink) continue;
    try {
      const res = await fetch(camp.adLink, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0' } });
      let m = res.url.match(/\/(?:product\/\d+\/|opaanlp\/\d+\/|i\.\d+\.)(\d+)/) || res.url.match(/itemId=(\d+)/);
      if (!m) { const html = await res.text().catch(() => ''); m = html.match(/itemId["']?\s*[:=]\s*["']?(\d{6,})/) || html.match(/\/(?:product\/\d+\/|opaanlp\/\d+\/|i\.\d+\.)(\d+)/); }
      if (m) { const o = await fetchProductOffer(Number(m[1]), env); if (o) { camp.offer = o; camp.advertisedItemId = Number(m[1]); } }
    } catch {}
  }
  // Link rastreável exibido: gerado pela API da Shopee (generateShortLink),
  // com os 5 Sub IDs embutidos. Nunca colar utm_content em link curto —
  // a Shopee ignora e o clique chega sem Sub ID. Se a API falhar, a campanha
  // fica sem link e com linkError visível, em vez de exibir link quebrado.
  await Promise.all((dash.campaigns || []).map(async (camp) => {
    if (!(camp.subIds || []).length) return;
    if (camp.affiliateLink) return; // já gerado pela API e salvo
    try {
      let originUrl = camp.originUrl || null;
      if (!originUrl && camp.offer && camp.offer.shopId && (camp.advertisedItemId || camp.offer.itemId)) {
        originUrl = `https://shopee.com.br/product/${camp.offer.shopId}/${camp.advertisedItemId || camp.offer.itemId}`;
      }
      if (!originUrl && (camp.link || camp.adLink)) {
        const resolved = await resolveOriginUrl(camp.link || camp.adLink).catch(() => null);
        if (resolved) { originUrl = resolved.originUrl; if (!camp.advertisedItemId) camp.advertisedItemId = resolved.itemId; }
      }
      if (!originUrl) throw new Error('não consegui identificar o produto do link para gerar pela API');
      camp.originUrl = originUrl;
      const cacheKey = subIdList(camp.subIds).join('-') + '|' + originUrl;
      if (!shortLinkCache.has(cacheKey)) {
        shortLinkCache.set(cacheKey, generateShortLink(originUrl, subIdList(camp.subIds), env)
          .catch((e) => { shortLinkCache.delete(cacheKey); throw e; }));
      }
      camp.shortLink = await shortLinkCache.get(cacheKey);
      camp.affiliateLink = camp.shortLink;
      camp.linkSource = 'shopee-api';
    } catch (e) {
      camp.affiliateLink = null;
      camp.linkError = 'Link rastreável indisponível: ' + e.message + '. Não use link antigo com utm_content colado — ele não marca Sub ID na Shopee.';
    }
  }));
  // Fotos dos produtos pendentes via productOfferV2 (cache por itemId).
  const imgCache = imgCacheGlobal;
  const missingImgs = [...new Set((dash.pendingProducts || []).map((x) => x.itemId).filter((id) => id && !(id in imgCache)))].slice(0, 40);
  await Promise.all(missingImgs.map(async (id) => { try { const o = await fetchProductOffer(id, env); imgCache[id] = (o && o.imageUrl) || null; } catch { imgCache[id] = null; } }));
  for (const prod of dash.pendingProducts || []) prod.image = prod.itemId ? imgCache[prod.itemId] || null : null;
  for (const camp of dash.campaigns || []) alertCommissionChange(camp, env);
  const result = { mode: 'live', missing: [], generatedAt: new Date().toISOString(), warnings, ...dash };
  if (!warnings.length) cache = { at: Date.now(), data: result };
  return result;
}

module.exports = { getDashboard, missingKeys };
