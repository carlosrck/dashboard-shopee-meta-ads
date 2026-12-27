'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { sign } = require('../lib/shopee');
const { buildDashboard, matchesCampaign, affiliateLink } = require('../lib/aggregate');
const { getDashboard, missingKeys } = require('../lib/handler');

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
  assert.equal(alf.affiliateLink, 'https://s.shopee.com.br/1W1qVCukG7?utm_content=dashmy4gxeaf-instagram---');
  assert.equal(affiliateLink({ subIds: ['a', 'instagram'], adLink: 'https://s.shopee.com.br/x' }), 'https://s.shopee.com.br/x?utm_content=a-instagram---');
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
