// Espião de achadinhos: anúncios ativos na Biblioteca do Meta que mencionam Shopee.
async function fetchSpyAds(q, env = process.env, fetchFn = fetch) {
  const token = env.META_ACCESS_TOKEN;
  if (!token) return { ads: [], warning: 'Token do Meta não configurado.' };
  const term = (q && q.trim()) || 'shopee';
  const params = new URLSearchParams({
    access_token: token,
    search_terms: term,
    ad_reached_countries: '["BR"]',
    ad_active_status: 'ACTIVE',
    ad_type: 'ALL',
    limit: '50',
    fields: 'id,page_name,ad_creative_bodies,ad_creative_link_titles,ad_creative_link_captions,ad_snapshot_url,ad_delivery_start_time,publisher_platforms',
  });
  const res = await fetchFn(`https://graph.facebook.com/v21.0/ads_archive?${params}`);
  const json = await res.json();
  if (!res.ok || json.error) {
    return { ads: [], warning: 'Biblioteca do Meta: ' + ((json.error && json.error.message) || res.status) };
  }
  const ads = (json.data || []).map((a) => ({
    id: a.id,
    page: a.page_name || '',
    text: (a.ad_creative_bodies || [])[0] || '',
    title: (a.ad_creative_link_titles || [])[0] || '',
    caption: (a.ad_creative_link_captions || [])[0] || '',
    snapshot: a.ad_snapshot_url || '',
    since: a.ad_delivery_start_time || '',
    platforms: a.publisher_platforms || [],
  })).filter((a) => /shopee/i.test(a.text + a.title + a.caption) || term !== 'shopee');
  const now = Date.now();
  for (const a of ads) {
    a.daysActive = a.since ? Math.max(0, Math.floor((now - new Date(a.since).getTime()) / 86400000)) : 0;
    a.scaled = a.daysActive >= 7; // no ar há 7+ dias = escalado/validado
  }
  // Quantos afiliados/páginas anunciando produto parecido (mesmo título normalizado).
  const groups = {};
  for (const a of ads) {
    const key = (a.title || a.text.slice(0, 60)).toLowerCase().replace(/[^a-z0-9à-ÿ ]/gi, '').trim().slice(0, 60);
    if (!key) continue;
    (groups[key] = groups[key] || new Set()).add(a.page);
    a.groupKey = key;
  }
  for (const a of ads) a.affiliates = a.groupKey ? groups[a.groupKey].size : 1;
  ads.sort((x, y) => y.daysActive - x.daysActive || y.affiliates - x.affiliates);
  return { ads, warning: null };
}
module.exports = { fetchSpyAds };
