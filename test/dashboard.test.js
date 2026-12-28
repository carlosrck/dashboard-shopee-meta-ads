'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { sign, generateShortLink, resolveOriginUrl, stripTrackingParams } = require('../lib/shopee');
const { buildDashboard, matchesCampaign, affiliateLink } = require('../lib/aggregate');
const { getDashboard, missingKeys } = require('../lib/handler');
const { utmContent, parseSubIds } = require('../lib/subid');

test('assinatura Shopee SHA256(AppId+Timestamp+Payload+Secret)', () => {
  const expected = crypto.createHash('sha256').update('123' + '1704067200' + '{"query":"x"}' + 'segredo').digest('hex');
  assert.equal(sign('123', 1704067200, '{"query":"x"}', 'segredo'), expected);
});

test('match de Sub ID no utmContent', () => {
  const c = { subIds: ['shortssais2', 'instagram'] };
  assert.ok(matchesCampaign('shortssais2-instagram---', c));
  assert.ok(!matchesCampaign('outro-facebook', c));
});

test('agregação: 1 campanha recebe toda a comissão; cancelado fora', () => {
  const now = Math.floor(Date.now() / 1000);
  const d = buildDashboard({
    config: { campaigns: [{ name: 'Saia shorts — Cópia', subIds: ['shortssais2', 'instagram'] }] },
    metaRows: [{ campaign_id: '1', campaign_name: 'Saia shorts — Cópia', spend: '10.00', date_start: '2026-12-23' }],
    conversions: [
      { purchaseTime: now, totalCommission: '25.50', utmContent: 'fatxyz', orders: [{ orderStatus: 'PENDING', items: [{ itemId: 1, itemName: 'X', itemTotalCommission: '25.50', qty: 1 }] }] },
      { purchaseTime: now, totalCommission: '99.00', utmContent: 'shortssais2-instagram', orders: [{ orderStatus: 'CANCELLED', items: [] }] },
    ],
  });
  assert.equal(d.campaigns[0].commission, 25.5);
  assert.equal(d.campaigns[0].profit, 15.5);
  assert.equal(d.pendingProducts.length, 1);
});

test('sem chaves: modo demonstração rotulado', async () => {
  assert.equal(missingKeys({}).length, 4);
  const d = await getDashboard({});
  assert.equal(d.mode, 'demo');
  assert.ok(d.campaigns.length >= 1);
  assert.ok(d.lastCompleteDay);
});

test('link rastreável salvo aparece na campanha do Meta com o mesmo Sub ID', () => {
  const d = buildDashboard({
    config: { campaigns: [
      { name: 'Saia shorts — Cópia', subIds: ['shortssais2', 'instagram'], link: 'https://s.shopee.com.br/3qPeD2XSmz' },
      { name: 'Shorts alfaiataria', subIds: ['dashmy4gxeaf', 'instagram'], advertisedItemId: 58256679669, link: 'https://s.shopee.com.br/1W1qVCukG7' },
    ] },
    metaRows: [{ campaign_id: '9', campaign_name: 'Shorts alfaiataria', spend: '1.68', date_start: '2026-12-26' }],
    budgets: { 9: { name: 'Shorts alfaiataria', status: 'ACTIVE' } },
    adLinks: { 9: { subs: ['dashmy4gxeaf', 'instagram'], link: 'https://s.shopee.com.br/1W1qVCukG7?utm_content=dashmy4gxeaf-instagram---' } },
    conversions: [],
  });
  const alf = d.campaigns.find((c) => c.name === 'Shorts alfaiataria');
  // Link antigo com utm_content colado em link curto NÃO é rastreável:
  // a Shopee ignora e o clique chega sem Sub ID. Só link da API é exibido.
  assert.equal(alf.affiliateLink, null);
  assert.equal(affiliateLink({ subIds: ['a', 'instagram'], adLink: 'https://s.shopee.com.br/x?utm_content=a-instagram---' }), null);
  assert.equal(affiliateLink({ subIds: ['a', 'instagram'], link: 'https://s.shopee.com.br/abc', linkSource: 'shopee-api' }), 'https://s.shopee.com.br/abc');
  assert.equal(affiliateLink({ subIds: ['a', 'instagram'], shortLink: 'https://s.shopee.com.br/xyz' }), 'https://s.shopee.com.br/xyz');
});

test('campanhas ativas primeiro, desativadas depois, ordem estável', () => {
  const d = buildDashboard({
    config: { campaigns: [] },
    metaRows: [
      { campaign_id: '1', campaign_name: 'Saia shorts — Cópia', spend: '0', date_start: '2026-12-26' },
      { campaign_id: '2', campaign_name: 'SHORTS MOLETON', spend: '1.11', date_start: '2026-12-26' },
      { campaign_id: '3', campaign_name: 'Shorts alfaiataria', spend: '3.69', date_start: '2026-12-26' },
      { campaign_id: '4', campaign_name: 'Outra ativa', spend: '0.50', date_start: '2026-12-26' },
    ],
    budgets: {
      1: { name: 'Saia shorts — Cópia', status: 'PAUSED' },
      2: { name: 'SHORTS MOLETON', status: 'PAUSED' },
      3: { name: 'Shorts alfaiataria', status: 'ACTIVE' },
      4: { name: 'Outra ativa', status: 'ACTIVE' },
    },
    conversions: [],
  });
  assert.deepEqual(d.campaigns.map((c) => c.name), ['Shorts alfaiataria', 'Outra ativa', 'Saia shorts — Cópia', 'SHORTS MOLETON']);
  assert.deepEqual(d.metaCampaigns.map((c) => c.name), ['Shorts alfaiataria', 'Outra ativa', 'SHORTS MOLETON', 'Saia shorts — Cópia']);
});

test('comissão sem Sub ID fica separada, fora da saia, dentro do total do dia', () => {
  // Caso real 27/12/2026: Short Alfaiataria Plus Size, R$ 2,81, Sub id vazio.
  const t = Math.floor(new Date('2026-12-27T18:58:29-03:00').getTime() / 1000);
  const d = buildDashboard({
    config: { campaigns: [
      { name: 'Saia shorts — Cópia', subIds: ['shortssais2', 'instagram'] },
      { name: 'Shorts alfaiataria', subIds: ['dashmy4gxeaf', 'instagram'] },
    ] },
    metaRows: [
      { campaign_id: '1', campaign_name: 'Saia shorts — Cópia', spend: '0', date_start: '2026-12-27' },
      { campaign_id: '2', campaign_name: 'Shorts alfaiataria', spend: '5.36', date_start: '2026-12-27' },
    ],
    budgets: { 1: { name: 'Saia shorts — Cópia', status: 'PAUSED' }, 2: { name: 'Shorts alfaiataria', status: 'ACTIVE' } },
    conversions: [
      { purchaseTime: t, totalCommission: '2.81', utmContent: '', orders: [{ orderStatus: 'PENDING', items: [{ itemId: 7, itemName: 'Short Alfaiataria Plus Size', itemPrice: '44.67', actualAmount: '44.67', itemTotalCommission: '2.81', qty: 1 }] }] },
      { purchaseTime: t, totalCommission: '10.00', utmContent: 'fatxyz123', orders: [{ orderStatus: 'PENDING', items: [{ itemId: 8, itemName: 'Antigo', itemTotalCommission: '10.00', qty: 1 }] }] },
      { purchaseTime: t, totalCommission: '8.90', utmContent: 'dashmy4gxeaf-instagram---', orders: [{ orderStatus: 'PENDING', items: [{ itemId: 9, itemName: 'Alfaiataria', itemTotalCommission: '8.90', qty: 1 }] }] },
    ],
  });
  const saia = d.campaigns.find((c) => c.name === 'Saia shorts — Cópia');
  const alf = d.campaigns.find((c) => c.name === 'Shorts alfaiataria');
  assert.equal(saia.commission, 10); // só o fat... antigo; os R$ 2,81 NÃO caem nela
  assert.equal(alf.commission, 8.9);
  assert.equal(d.noSubId.commission, 2.81);
  assert.equal(d.noSubId.orders, 1);
  const dia = d.series.filter((s) => s.date === '2026-12-27');
  assert.equal(dia.reduce((a, s) => a + s.commission, 0).toFixed(2), '21.71'); // total do dia preservado
  const semSub = dia.find((s) => s.campaignId === 'sem-sub-id');
  assert.ok(semSub && semSub.commission === 2.81 && semSub.gmv === 44.67);
  const pend = d.pendingProducts.find((p) => p.itemId === 7);
  assert.ok(pend.noSubId && pend.campaignId === 'sem-sub-id');
});

test('utm_content novo: 5 slots preenchidos, sem traço de slot vazio; antigo segue reconhecido', () => {
  assert.equal(utmContent(['dashmy4gxeaf', 'instagram']), 'dashmy4gxeaf-instagram-ads-dash-v1');
  assert.deepEqual(parseSubIds('dashmy4gxeaf-instagram-ads-dash-v1'), ['dashmy4gxeaf', 'instagram']);
  assert.deepEqual(parseSubIds('dashmy4gxeaf-instagram---'), ['dashmy4gxeaf', 'instagram']);
  assert.deepEqual(parseSubIds('shortssais2-instagram---'), ['shortssais2', 'instagram']);
  const c = { subIds: ['dashmy4gxeaf', 'instagram'] };
  assert.ok(matchesCampaign('dashmy4gxeaf-instagram-ads-dash-v1', c));
  assert.ok(matchesCampaign('dashmy4gxeaf-instagram---', c));
});

test('generateShortLink: mutation com originUrl limpa e 5 Sub IDs (mock)', async () => {
  let sent = null;
  const fetchFn = async (url, opts) => {
    sent = JSON.parse(opts.body).query;
    return { ok: true, json: async () => ({ data: { generateShortLink: { shortLink: 'https://s.shopee.com.br/NovoLink123' } } }) };
  };
  const link = await generateShortLink(
    'https://shopee.com.br/product/1366786187/58256679669?utm_content=outro-instagram---&sp_atk=zzz',
    ['dashmy4gxeaf', 'instagram', 'ads', 'dash', 'v1'],
    { SHOPEE_APP_ID: '123', SHOPEE_APP_SECRET: 'segredo' }, fetchFn);
  assert.equal(link, 'https://s.shopee.com.br/NovoLink123');
  assert.match(sent, /mutation \{ generateShortLink\(input: \{ originUrl: "https:\/\/shopee\.com\.br\/product\/1366786187\/58256679669", subIds: \["dashmy4gxeaf","instagram","ads","dash","v1"\] \}\) \{ shortLink \} \}/);
});

test('generateShortLink: erro da API propaga, sem link quebrado', async () => {
  const fetchFn = async () => ({ ok: true, json: async () => ({ errors: [{ message: 'invalid subIds' }] }) });
  await assert.rejects(
    generateShortLink('https://shopee.com.br/product/1/2', ['a'], { SHOPEE_APP_ID: '1', SHOPEE_APP_SECRET: 'x' }, fetchFn),
    /Shopee API: invalid subIds/);
  const fetchVazio = async () => ({ ok: true, json: async () => ({ data: { generateShortLink: { shortLink: null } } }) });
  await assert.rejects(
    generateShortLink('https://shopee.com.br/product/1/2', ['a'], { SHOPEE_APP_ID: '1', SHOPEE_APP_SECRET: 'x' }, fetchVazio),
    /não devolveu link válido/);
});

test('resolveOriginUrl: link curto resolve até product/shop/item (mock)', async () => {
  const fetchFn = async () => ({ url: 'https://shopee.com.br/opaanlp/1062682969/40904326409?x=1', text: async () => '' });
  const r = await resolveOriginUrl('https://s.shopee.com.br/1W1qVCukG7?utm_content=dashmy4gxeaf-instagram---', fetchFn);
  assert.equal(r.originUrl, 'https://shopee.com.br/product/1062682969/40904326409');
  assert.equal(r.itemId, 40904326409);
  const direto = await resolveOriginUrl('https://shopee.com.br/product/1366786187/58256679669?utm_source=x', fetchFn);
  assert.equal(direto.originUrl, 'https://shopee.com.br/product/1366786187/58256679669');
  assert.equal(stripTrackingParams('https://s.shopee.com.br/x?utm_content=a-b---'), 'https://s.shopee.com.br/x');
});

test('campanha com link da API (sem utm visível) casa pelo link salvo', () => {
  const d = buildDashboard({
    config: { campaigns: [{ name: 'Produto novo', subIds: ['dashabc123', 'instagram'], link: 'https://s.shopee.com.br/ApiLink999', originUrl: 'https://shopee.com.br/product/1/2', linkSource: 'shopee-api' }] },
    metaRows: [{ campaign_id: '77', campaign_name: 'Campanha Meta X', spend: '6.00', date_start: '2026-12-28' }],
    budgets: { 77: { name: 'Campanha Meta X', status: 'ACTIVE' } },
    adLinks: { 77: { subs: [], link: 'https://s.shopee.com.br/ApiLink999' } },
    conversions: [{ purchaseTime: Math.floor(new Date('2026-12-28T12:00:00-03:00').getTime() / 1000), totalCommission: '8.90', utmContent: 'dashabc123-instagram-ads-dash-v1', orders: [{ orderStatus: 'PENDING', items: [{ itemId: 2, itemName: 'P', itemTotalCommission: '8.90', qty: 1 }] }] }],
  });
  const camp = d.campaigns.find((c) => c.metaCampaignId === '77');
  assert.deepEqual(camp.subIds, ['dashabc123', 'instagram']);
  assert.equal(camp.commission, 8.9);
  assert.equal(camp.affiliateLink, 'https://s.shopee.com.br/ApiLink999');
});
