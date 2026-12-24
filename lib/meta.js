'use strict';

// Gasto diário por campanha na Meta Marketing API.
async function fetchDailySpend(since, until, env = process.env, fetchFn = fetch) {
  const account = String(env.META_AD_ACCOUNT_ID || '').replace(/^act_/, '');
  const params = new URLSearchParams({
    level: 'campaign',
    time_increment: '1',
    fields: 'campaign_id,campaign_name,spend,impressions,inline_link_clicks',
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

module.exports = { fetchDailySpend };
