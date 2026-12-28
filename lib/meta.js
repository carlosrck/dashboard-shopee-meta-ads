'use strict';
const { parseSubIds } = require('./subid');

// Gasto diário por campanha na Meta Marketing API.
async function fetchDailySpend(since, until, env = process.env, fetchFn = fetch) {
  const account = String(env.META_AD_ACCOUNT_ID || '').replace(/^act_/, '');
  const params = new URLSearchParams({
    level: 'campaign',
    time_increment: '1',
    fields: 'campaign_id,campaign_name,spend,impressions,clicks,inline_link_clicks,cpc,cpm,ctr',
    time_range: JSON.stringify({ since, until }),
    limit: '500',
    access_token: env.META_ACCESS_TOKEN || '',
  });
  let url = `https://graph.facebook.com/v21.0/act_${account}/insights?${params}`;
  const rows = [];
  for (let page = 0; page < 20 && url; page++) {
    const res = await fetchFn(url);
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) {
      throw new Error(`Meta API: ${(json.error && json.error.message) || 'HTTP ' + res.status}`);
    }
    for (const r of json.data || []) rows.push(r);
    url = (json.paging && json.paging.next) || null;
  }
  return rows;
}


// Orçamento e status das campanhas.
async function fetchCampaignBudgets(env = process.env, fetchFn = fetch) {
  const account = String(env.META_AD_ACCOUNT_ID || '').replace(/^act_/, '');
  const params = new URLSearchParams({ fields: 'name,effective_status,daily_budget,lifetime_budget', limit: '200', access_token: env.META_ACCESS_TOKEN || '' });
  const res = await fetchFn(`https://graph.facebook.com/v21.0/act_${account}/campaigns?${params}`);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(`Meta API: ${(json.error && json.error.message) || 'HTTP ' + res.status}`);
  const out = {};
  for (const c of json.data || []) out[c.id] = { name: c.name, status: c.effective_status, dailyBudget: c.daily_budget ? Number(c.daily_budget) / 100 : null, lifetimeBudget: c.lifetime_budget ? Number(c.lifetime_budget) / 100 : null };
  return out;
}

// Sub IDs de cada campanha, lidos do link do anúncio (utm_content).
async function fetchAdLinks(env = process.env, fetchFn = fetch) {
  const account = String(env.META_AD_ACCOUNT_ID || '').replace(/^act_/, '');
  const params = new URLSearchParams({
    fields: 'campaign_id,effective_status,creative{object_story_spec,asset_feed_spec,url_tags}',
    limit: '200', access_token: env.META_ACCESS_TOKEN || '',
  });
  let url = `https://graph.facebook.com/v21.0/act_${account}/ads?${params}`;
  const out = {};
  for (let page = 0; page < 10 && url; page++) {
    const res = await fetchFn(url);
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) throw new Error(`Meta API: ${(json.error && json.error.message) || 'HTTP ' + res.status}`);
    for (const ad of json.data || []) {
      const creative = ad.creative || {};
      const blob = JSON.stringify(creative);
      const urls = blob.match(/https?:[^" ]+/g) || [];
      const link = (urls.find((u) => u.includes('s.shopee')) || urls.find((u) => u.includes('shopee.com.br')) || '').replace(/\\\//g, '/').replace(/[\\"']+$/, '');
      const m = blob.match(/utm_content=([^&"\\]+)/);
      const subs = m ? parseSubIds(decodeURIComponent(m[1])) : [];
      // Link gerado pela API da Shopee não carrega utm_content visível: o
      // Sub ID vai embutido no link curto. Guardamos o link mesmo sem utm
      // para casar com o link salvo da campanha no aggregate.
      if ((subs.length || link) && !out[ad.campaign_id]) out[ad.campaign_id] = { subs, link };
    }
    url = (json.paging && json.paging.next) || null;
  }
  return out;
}
module.exports = { fetchDailySpend, fetchCampaignBudgets, fetchAdLinks };
