# Dashboard Shopee × Meta Ads — site standalone

Site comum do seu dashboard, pronto para hospedar de graça e ligar a **API oficial da Shopee** direto, sem depender de portal aberto. Ele cruza a comissão da Shopee (por Sub ID) com o gasto das campanhas do Meta Ads e mostra ROAS, gasto, comissão e lucro por dia e por campanha.

> ⚠️ **Nunca compartilhe suas chaves** (App Secret da Shopee e token do Meta) com ninguém, nem por chat. Elas vão só nas variáveis de ambiente do serviço de hospedagem.

## O que você precisa

1. **App ID e App Secret da Shopee** — são as credenciais da API de afiliados. Se ainda não tem, solicite no Portal do Afiliado (Central de Ajuda → Fale conosco por e-mail → cenário "Quero ativar a API"). A Shopee responde por e-mail com as credenciais.
2. **Token do Meta Ads** com permissão `ads_read` — crie em [developers.facebook.com](https://developers.facebook.com) → seu app → Ferramentas → Explorador da API Graph → gerar token com `ads_read`. Para não expirar rápido, use um token de usuário do sistema no Gerenciador de Negócios.
3. **ID da conta de anúncios** — no Gerenciador de Anúncios, é o número da conta (sem o `act_`).

## Hospedar grátis no Render (recomendado)

1. Crie uma conta grátis em [render.com](https://render.com).
2. Suba esta pasta para um repositório no GitHub (pode ser privado) **sem** colocar nenhuma chave nos arquivos.
3. No Render: **New → Blueprint** (ele lê o `render.yaml` deste pacote) ou **New → Web Service** apontando para o repositório, com Start Command `node server.js`.
4. Em **Environment**, preencha as variáveis:
   - `SHOPEE_APP_ID` — seu App ID da Shopee
   - `SHOPEE_APP_SECRET` — seu App Secret da Shopee
   - `META_ACCESS_TOKEN` — token do Meta com `ads_read`
   - `META_AD_ACCOUNT_ID` — número da conta de anúncios
   - `DASHBOARD_PASSWORD` — uma senha sua para proteger o dashboard (recomendado)
5. Clique em **Deploy**. O endereço fica tipo `https://dashboard-shopee-meta-ads.onrender.com`.

No plano grátis o serviço "dorme" sem acesso: a primeira abertura do dia pode levar alguns segundos. Normal.

## Alternativa: Vercel

Suba a pasta num repositório GitHub, importe em [vercel.com](https://vercel.com) como projeto novo e preencha as mesmas variáveis em **Settings → Environment Variables**. O `vercel.json` e a rota `api/dashboard.js` já estão prontos.

## Campanhas e Sub IDs (`config.json`)

Cada campanha nova: adicione uma entrada em `config.json` com o nome igual ao do Meta Ads, os Sub IDs do link de afiliado e o `advertisedItemId` (ID do produto anunciado, para o campo "comissão atual"). Campanhas que aparecerem no Meta sem cadastro entram sozinhas com o selo "Sub ID pendente". Com uma campanha só, toda a comissão conta para ela; com várias, cada comissão vai para a campanha do seu Sub ID.

## Rodar no seu computador (teste)

```bash
node server.js
# abra http://localhost:3000
```

Sem as variáveis configuradas, o site abre em **modo demonstração** com dados de exemplo claramente rotulados. Para testar com suas chaves localmente, defina as variáveis no terminal antes de rodar — nunca grave as chaves em arquivo do projeto.

## Limitações honestas

- A API da Shopee libera no máximo ~90 dias de histórico por consulta; o dashboard busca os últimos 30 dias.
- Os campos da API foram implementados a partir da documentação pública; se a Shopee mudar algum nome de campo, pode ser preciso um ajuste pequeno no código (`lib/shopee.js` / `lib/aggregate.js`).
- A comissão do `conversionReport` é estimada até a validação final da Shopee.
- O token do Meta expira conforme o tipo gerado; se o gasto parar de atualizar, gere um token novo e troque a variável no Render/Vercel.
