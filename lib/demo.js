'use strict';
// Dados de EXEMPLO para o modo demonstração (sem chaves configuradas).
// Não são dados reais de nenhuma conta.
function demoData() {
  const now = Math.floor(Date.now() / 1000);
  const day = 86400;
  const conversions = [];
  const metaRows = [];
  const sample = [
    { spend: 12.63, commission: 43.35 }, { spend: 10.39, commission: 16.91 },
    { spend: 17.10, commission: 44.60 }, { spend: 17.86, commission: 7.93 },
    { spend: 13.69, commission: 34.21 }, { spend: 24.25, commission: 59.39 },
    { spend: 10.98, commission: 27.24 }, { spend: 11.96, commission: 16.48 },
  ];
  sample.forEach((s, i) => {
    const daysAgo = sample.length - i;
    const date = new Date((now - daysAgo * day) * 1000).toISOString().slice(0, 10);
    metaRows.push({ campaign_id: 'demo1', campaign_name: 'Saia shorts — Cópia', spend: s.spend, impressions: 1800, inline_link_clicks: 150, date_start: date });
    conversions.push({
      purchaseTime: now - daysAgo * day, conversionId: 'demo-' + i, totalCommission: s.commission,
      utmContent: 'shortssais2-instagram',
      orders: [{ orderId: 'demo-' + i, orderStatus: 'PENDING', items: [{ itemId: 22094323212, itemName: 'Short Saia Feminino Jeans Casual com Abertura Lateral (exemplo)', shopName: 'Loja exemplo', itemPrice: 89, qty: 1, itemTotalCommission: s.commission }] }],
    });
  });
  const offers = { 22094323212: { itemId: 22094323212, productName: 'Short Saia Feminino Jeans Casual (exemplo)', priceMin: 89, commissionRate: '0.1600', sellerCommissionRate: '0.1300', shopeeCommissionRate: '0.0300', commission: '14.24' } };
  return { conversions, metaRows, offers };
}
module.exports = { demoData };
