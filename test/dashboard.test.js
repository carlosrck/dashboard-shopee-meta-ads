'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { sign } = require('../lib/shopee');
const { buildDashboard, matchesCampaign } = require('../lib/aggregate');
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
