# AfiliadoDash — Shopee × Meta Ads

Dashboard SaaS para afiliados da Shopee que anunciam no Meta Ads: cruza gasto de anúncios com comissões da Shopee por Sub ID e mostra ROAS, lucro e comissão atual de cada campanha em tempo real.

🔗 **No ar:** https://dashboard-shopee-meta-ads.onrender.com

## Funcionalidades

- **Visão geral** com gasto, comissão, lucro, ROI e ROAS por período (último dia, ontem, 7/30 dias, personalizado)
- **Página Meta Ads** com CPC, CPM, CTR, cliques, orçamento e ROAS por campanha
- **Cadastro só colando o link** da Shopee — Sub ID gerado automaticamente e campanha reconhecida pelo link do anúncio
- **Comissão atual automática** do produto anunciado, com alerta quando ela muda
- **Produtos pendentes** com foto, agrupados por dia
- **App instalável (PWA)** com notificações push de resultado diário e de mudança de comissão
- Login com "manter conectado" e layout responsivo (menu lateral no desktop, inferior no celular)

## Stack

- Node.js (somente biblioteca padrão, zero dependências)
- Shopee Affiliate Open API (assinatura SHA256)
- Meta Graph API (Marketing API)
- Web Push (VAPID) implementado do zero
- Deploy no Render

## Como rodar

```bash
cp .env.example .env  # preencha suas chaves
node server.js        # http://localhost:3000
npm test
```

## Variáveis de ambiente

Veja `.env.example`: `SHOPEE_APP_ID`, `SHOPEE_APP_SECRET`, `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID`, `DASHBOARD_PASSWORD`.

---

Construído para resolver um problema real de operação como afiliado: saber, todo dia de manhã, se as campanhas deram lucro — sem planilha e sem comando manual.
