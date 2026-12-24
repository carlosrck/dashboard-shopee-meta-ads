'use strict';
const fs = require('fs');
const path = require('path');
const { fetchConversions, fetchProductOffer } = require('./shopee');
const { fetchDailySpend, fetchCampaignBudgets, fetchAdLinks } = require('./meta');
const { buildDashboard } = require('./aggregate');
const { demoData } = require('./demo');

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

async function getDashboard(env = process.env, days = 30) {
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
  try {
    conversions = await fetchConversions(Math.floor(start.getTime() / 1000), Math.floor(end.getTime() / 1000), env);
  } catch (e) { warnings.push(e.message); }
  try {
    metaRows = await fetchDailySpend(isoDay(start), isoDay(end), env);
    budgets = await fetchCampaignBudgets(env).catch(() => ({}));
    adLinks = await fetchAdLinks(env).catch(() => ({}));
  } catch (e) { warnings.push(e.message); }
  for (const c of config.campaigns || []) {
    if (!c.advertisedItemId) continue;
    try { const o = await fetchProductOffer(c.advertisedItemId, env); if (o) offers[c.advertisedItemId] = o; }
    catch (e) { warnings.push('Comissão atual: ' + e.message); }
  }
  const dash = buildDashboard({ conversions, metaRows, config, offers, budgets, adLinks });
  // Fotos dos produtos pendentes via productOfferV2 (cache por itemId).
  const imgCache = {};
  for (const prod of dash.pendingProducts || []) {
    if (!prod.itemId) continue;
    if (!(prod.itemId in imgCache)) {
      if (Object.keys(imgCache).length >= 40) { imgCache[prod.itemId] = null; }
      else { try { const o = await fetchProductOffer(prod.itemId, env); imgCache[prod.itemId] = (o && o.imageUrl) || null; } catch { imgCache[prod.itemId] = null; } }
    }
    prod.image = imgCache[prod.itemId];
  }
  return { mode: 'live', missing: [], generatedAt: new Date().toISOString(), warnings, ...dash };
}

module.exports = { getDashboard, missingKeys };
