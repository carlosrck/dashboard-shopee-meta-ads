'use strict';

const TZ = 'America/Sao_Paulo';
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
function dayKeyFromUnix(sec) { return dayFmt.format(new Date(Number(sec) * 1000)); }
function num(v) { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; }
function tokens(s) { return String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); }

// Uma conversão pertence à campanha se o utmContent contém os Sub IDs dela.
function matchesCampaign(utmContent, campaign) {
  const t = tokens(utmContent);
  const subs = (campaign.subIds || []).map((s) => String(s).toLowerCase()).filter(Boolean);
  if (!subs.length) return false;
  return subs.every((s) => t.includes(s)) || t.includes(subs[0]);
}

// Conversão SEM Sub ID (utmContent vazio/só separadores/só canal): a Shopee
// às vezes não marca o Sub ID. Não dá pra inventar atribuição — essa comissão
// fica separada e sinalizada, fora de qualquer campanha, mas dentro do total
// do dia. Diferente de Sub ID presente sem campanha (ex.: fat... antigo), que
// segue a regra histórica e vai pra campanha principal.
const NO_SUB_ID = 'sem-sub-id';
const CHANNEL_TOKENS = new Set(['instagram', 'facebook', 'faceads', 'others', 'shopee']);
function hasNoSubId(utmContent) {
  const t = tokens(utmContent);
  return !t.length || t.every((x) => CHANNEL_TOKENS.has(x));
}

function conversionCommission(node) {
  // Defensivo: nomes variam entre regiões/versões da API.
  return num(node.totalCommission ?? node.estimatedTotalCommission ?? node.grossCommission ?? node.netCommission);
}
// Link rastreável de afiliado da campanha: SÓ o link curto gerado pela API
// da Shopee (generateShortLink, Sub IDs embutidos na geração). Colar
// utm_content num link curto já encurtado não marca Sub ID no relatório da
// Shopee — link assim não é exibido como rastreável. A geração via API fica
// no handler (precisa de credencial); aqui só devolvemos o já gerado/salvo.
function affiliateLink(campaign) {
  if (!campaign) return null;
  if (campaign.shortLink) return campaign.shortLink;
  if (campaign.linkSource === 'shopee-api' && campaign.link) return campaign.link;
  return null;
}
function normLink(u) { try { const x = new URL(String(u || '')); return x.origin + x.pathname; } catch { return String(u || '').split('?')[0]; } }
function orderStatus(node) {
  const orders = node.orders || [];
  if (orders.length && orders[0].orderStatus) return String(orders[0].orderStatus).toUpperCase();
  return String(node.orderStatus || '').toUpperCase();
}

// conversions: nós do conversionReport | metaRows: linhas de insights | config: config.json
function buildDashboard({ conversions = [], metaRows = [], config = {}, offers = {}, budgets = {}, adLinks = {} }) {
  let campaigns = (config.campaigns || []).map((c, i) => ({
    id: 'camp-' + i,
    name: c.name || ('Campanha ' + (i + 1)),
    metaCampaignId: c.metaCampaignId || '',
    subIds: c.subIds || [],
    advertisedItemId: c.advertisedItemId || null,
    spend: 0, commission: 0, orders: 0, impressions: 0, clicks: 0,
    offer: c.advertisedItemId ? (offers[c.advertisedItemId] || null) : null, adLink: c.link || null, link: c.link || null, originUrl: c.originUrl || null, linkSource: c.linkSource || null,
  }));
  const byMetaId = new Map(campaigns.filter((c) => c.metaCampaignId).map((c) => [String(c.metaCampaignId), c]));
  const byName = new Map(campaigns.map((c) => [c.name.toLowerCase(), c]));
  const seriesMap = new Map(); // date|campaignId -> linha
  function series(date, campaignId) {
    const k = date + '|' + campaignId;
    if (!seriesMap.has(k)) seriesMap.set(k, { date, campaignId, spend: 0, commission: 0, orders: 0, gmv: 0 });
    return seriesMap.get(k);
  }

  for (const r of metaRows) {
    let c = byMetaId.get(String(r.campaign_id)) || byName.get(String(r.campaign_name || '').toLowerCase());
    if (!c && adLinks[String(r.campaign_id)]) {
      // Campanha reconhecida automaticamente pelo Sub ID do link do anúncio.
      const al = adLinks[String(r.campaign_id)]; c = { id: 'meta-' + r.campaign_id, name: r.campaign_name || String(r.campaign_id), metaCampaignId: String(r.campaign_id), subIds: Array.isArray(al) ? al : al.subs, adLink: Array.isArray(al) ? null : al.link, advertisedItemId: null, spend: 0, commission: 0, orders: 0, impressions: 0, clicks: 0, offer: null };
      campaigns.push(c); byMetaId.set(String(r.campaign_id), c);
    }
    if (c && !c.metaCampaignId) { c.metaCampaignId = String(r.campaign_id); byMetaId.set(String(r.campaign_id), c); }
    if (!c && (config.campaigns || []).length === 1 && campaigns.length === 1) continue; // pausadas sem Sub ID fora enquanto só 1 ativa
    if (!c) { // campanha nova no Meta: entra sozinha, sem Sub ID vinculado ainda
      c = { id: 'meta-' + r.campaign_id, name: r.campaign_name || String(r.campaign_id), metaCampaignId: String(r.campaign_id), subIds: [], advertisedItemId: null, spend: 0, commission: 0, orders: 0, impressions: 0, clicks: 0, offer: null, subIdPending: true };
      campaigns.push(c); byMetaId.set(String(r.campaign_id), c);
    }
    const spend = num(r.spend);
    c.spend += spend; c.impressions += num(r.impressions); c.clicks += num(r.inline_link_clicks);
    const st = (budgets[String(r.campaign_id)] || {}).status; if (r.date_start && ((c.subIds || []).length || st === 'ACTIVE')) series(r.date_start, c.id).spend += spend;
  }

  // Campanha nova no Meta ainda sem gasto: entra pela lista de orçamentos/status.
  for (const [mid, b] of Object.entries(budgets)) {
    if (byMetaId.has(String(mid))) continue;
    const al = adLinks[String(mid)];
    const c = { id: 'meta-' + mid, name: b.name || String(mid), metaCampaignId: String(mid), subIds: al ? (Array.isArray(al) ? al : al.subs) : [], adLink: al && !Array.isArray(al) ? al.link : null, advertisedItemId: null, spend: 0, commission: 0, orders: 0, impressions: 0, clicks: 0, offer: null, subIdPending: !al };
    campaigns.push(c); byMetaId.set(String(mid), c);
  }
  // Campanha casada por nome/id também herda Sub IDs e link do anúncio no Meta.
  for (const c of campaigns) {
    const al = c.metaCampaignId && adLinks[String(c.metaCampaignId)];
    if (!al) continue;
    if (!(c.subIds || []).length && !Array.isArray(al)) c.subIds = al.subs || [];
    if (!c.adLink && !Array.isArray(al) && al.link) c.adLink = al.link;
  }
  // Link da API Shopee não tem utm visível: campanha do Meta casa com a
  // cadastrada pela URL exata do link salvo (gerado no Novo produto/handler).
  for (const c of campaigns) {
    if ((c.subIds || []).length || !c.adLink) continue;
    const saved = campaigns.find((x) => x !== c && (x.subIds || []).length && x.link && normLink(x.link) === normLink(c.adLink));
    if (saved) { c.subIds = saved.subIds; if (!c.advertisedItemId) c.advertisedItemId = saved.advertisedItemId; if (!c.originUrl) c.originUrl = saved.originUrl; c.link = saved.link; c.linkSource = saved.linkSource; c.offer = c.offer || saved.offer; }
  }
  // Produto cadastrado no Novo produto casa com a campanha do Meta pelo Sub ID:
  // transfere produto/comissão e some da lista (não é campanha fantasma).
  campaigns = campaigns.filter((c) => {
    if (c.metaCampaignId || campaigns.length === 1) return true;
    const key = (c.subIds || []).join('/');
    const target = key && campaigns.find((x) => x !== c && x.metaCampaignId && (x.subIds || []).join('/') === key);
    if (target) { if (!target.advertisedItemId && c.advertisedItemId) { target.advertisedItemId = c.advertisedItemId; target.offer = c.offer; } if (c.link || c.adLink) { target.link = c.link || c.adLink; target.adLink = c.adLink || c.link; } if (c.originUrl) target.originUrl = c.originUrl; if (c.linkSource) target.linkSource = c.linkSource; return false; }
    return false;
  });
  for (const c of campaigns) c.status = c.metaCampaignId ? ((budgets[String(c.metaCampaignId)] || {}).status || null) : null;
  const activeWithSub = campaigns.filter((x) => (x.subIds || []).length && x.status === 'ACTIVE');
  const soleActive = activeWithSub.length === 1 ? activeWithSub[0] : (campaigns.filter((x) => (x.subIds || []).length && !x.status).length === 1 && !campaigns.some((x) => x.status) ? campaigns.find((x) => (x.subIds || []).length) : null);
  const pendingMap = new Map();
  let unassignedCommission = 0, unassignedOrders = 0;
  const noSubId = { commission: 0, orders: 0, gmv: 0 };
  for (const node of conversions) {
    const status = orderStatus(node);
    if (status === 'CANCELLED' || status === 'UNPAID') continue; // sem comissão
    const commission = conversionCommission(node);
    const date = dayKeyFromUnix(node.purchaseTime);
    const semSubId = hasNoSubId(node.utmContent);
    let c = semSubId ? null : campaigns.find((x) => matchesCampaign(node.utmContent, x));
    // Sub ID presente mas sem campanha (fat... antigo): regra histórica, principal.
    // Sub ID vazio: NUNCA cai na principal — fica separado/sinalizado.
    if (!c && !semSubId) c = campaigns.find((x) => x.id.startsWith('camp-') && (x.subIds || []).length) || soleActive || campaigns.find((x) => (x.subIds || []).length);
    if (!c && !semSubId) { unassignedCommission += commission; unassignedOrders++; continue; }
    let gmv = 0;
    for (const order of node.orders || []) for (const item of order.items || []) gmv += num(item.actualAmount) > 0 ? num(item.actualAmount) : num(item.itemPrice) * (num(item.qty) || 1);
    const campaignId = c ? c.id : NO_SUB_ID;
    if (c) { c.commission += commission; c.orders++; c.gmv = (c.gmv || 0) + gmv; }
    else { noSubId.commission += commission; noSubId.orders++; noSubId.gmv += gmv; }
    const s = series(date, campaignId); s.commission += commission; s.orders++; s.gmv += gmv;
    if (status === 'PENDING') {
      for (const order of node.orders || []) {
        for (const item of order.items || []) {
          const k = date + '|' + campaignId + '|' + (item.itemId || item.itemName);
          if (!pendingMap.has(k)) pendingMap.set(k, { date, campaignId, noSubId: semSubId, itemId: item.itemId || null, name: item.itemName || 'Produto', shopName: item.shopName || '', price: num(item.itemPrice), qty: 0, commission: 0, orders: 0 });
          const p = pendingMap.get(k);
          p.qty += num(item.qty) || 1; p.commission += num(item.itemTotalCommission); p.orders++;
        }
      }
    }
  }

  const metaMap = new Map();
  for (const r of metaRows) {
    const id = String(r.campaign_id);
    if (!metaMap.has(id)) metaMap.set(id, { id, name: r.campaign_name || id, spend: 0, impressions: 0, clicks: 0, daily: {} });
    const m = metaMap.get(id);
    m.spend += num(r.spend); m.impressions += num(r.impressions); m.clicks += num(r.inline_link_clicks) || num(r.clicks);
    if (r.date_start) { const d = m.daily[r.date_start] || (m.daily[r.date_start] = { spend: 0, impressions: 0, clicks: 0 }); d.spend += num(r.spend); d.impressions += num(r.impressions); d.clicks += num(r.inline_link_clicks) || num(r.clicks); }
  }
  const metaCampaigns = [...metaMap.values()].map((m) => ({ ...m, status: (budgets[m.id] || {}).status || null, dailyBudget: (budgets[m.id] || {}).dailyBudget ?? null, lifetimeBudget: (budgets[m.id] || {}).lifetimeBudget ?? null }))
    .sort((a, b) => (b.status === 'ACTIVE') - (a.status === 'ACTIVE') || b.spend - a.spend);
  const seriesRows = [...seriesMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  const dates = [...new Set(seriesRows.map((s) => s.date))].sort();
  const todaySP = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const lastCompleteDay = [...dates].reverse().find((d) => d < todaySP &&
    seriesRows.some((s) => s.date === d && (s.spend > 0 || s.commission > 0))
  ) || dates[dates.length - 1] || null;

  for (const c of campaigns) {
    c.profit = c.commission - c.spend;
    c.roas = c.spend > 0 ? c.commission / c.spend : null;
    c.affiliateLink = affiliateLink(c);
  }
  // Ativas primeiro, desativadas depois; ordem estável dentro de cada grupo.
  // Vale para lista Campanhas, seletor e Campanhas cadastradas (todos leem daqui).
  campaigns.sort((a, b) => (b.status === 'ACTIVE') - (a.status === 'ACTIVE'));
  return {
    campaigns,
    metaCampaigns,
    series: seriesRows,
    pendingProducts: [...pendingMap.values()].sort((a, b) => b.date.localeCompare(a.date) || b.commission - a.commission),
    unassigned: { commission: unassignedCommission, orders: unassignedOrders },
    noSubId,
    lastCompleteDay,
  };
}

module.exports = { buildDashboard, matchesCampaign, dayKeyFromUnix, affiliateLink, hasNoSubId, NO_SUB_ID };
