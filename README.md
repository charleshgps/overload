# Overload

App de treino para registrar séries, cargas e peso corporal. PWA feito para o iPhone: abra o endereço no Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.

Os dados ficam só no aparelho (localStorage). Use Plano > Exportar backup de vez em quando.

Endereço: https://charleshgps.github.io/overload/

## Desenvolvimento

Requer Node 22 ou mais novo.

```bash
npm install
npm run dev        # servidor local com recarga automática
npm test           # testes de unidade (Vitest)
npm run test:e2e   # testes de ponta a ponta (Playwright; na primeira vez: npx playwright install chromium)
npm run build      # checa os tipos e gera dist/
npm run preview    # serve o dist/ em http://localhost:4173/overload/
```

Antes de rodar `npm run test:e2e`, feche qualquer `npm run preview` aberto na porta 4173: o Playwright reaproveita o servidor que encontrar e testaria um build antigo.

A publicação no GitHub Pages é feita pelo fluxo `.github/workflows/deploy.yml` a cada push na `main`.

## Estrutura

```
src/
  main.ts              inicialização (bloqueio, dados, render)
  app.ts               render das abas e do menu
  handlers.ts          cliques e entradas (delegação de eventos)
  state.ts             estado de tela e gravação
  lib/                 datas, números, escape de HTML
  i18n/                t(), idioma atual e catálogos pt-BR, en, es
  domain/              tipos e catálogo de treinos
  store/days.ts        leitura e escrita dos dias, backup
  features/            telas Treino, Evolução, Plano e bloqueio local
  ui/                  cronômetro, aviso (toast), formatação
  styles/app.css
tests/unit/            Vitest
tests/e2e/             Playwright
```

Nenhum texto visível fica fora de `src/i18n/`; um teste falha se aparecer letra acentuada em outro arquivo de `src/`.

## Como adicionar um idioma

1. Copie `src/i18n/en.json` para `src/i18n/<código>.json` e traduza todos os valores (o teste exige as mesmas chaves nos catálogos).
2. Em `src/i18n/index.ts`, inclua o código no tipo `Locale`, em `LOCALES`, no objeto `catalogs` e, se quiser detecção automática, em `detectLocale`.
3. Acrescente a chave `lang.<código>` (o nome do idioma escrito nele mesmo) em todos os catálogos.

## Banco de dados

As migrações ficam em `supabase/migrations/`. `npm run test:db` as aplica num Postgres em memória (PGlite) e testa regras por linha, conflitos e limites, sem rede.

Para testar o isolamento entre usuários no Supabase de verdade, use um projeto separado só para testes (nunca o de produção):

1. Copie `.env.test.example` para `.env.test` (ignorado pelo git) e preencha `TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY`, `TEST_SUPABASE_SERVICE_KEY` e `TEST_DB_URL` com os dados do projeto de testes. A chave *service role* nunca recebe o prefixo `VITE_` e nunca vai para o app.
2. `npm run db:push:test` aplica as migrações no projeto de testes. O script lê `TEST_DB_URL` do `.env.test` (funciona no Windows e não imprime a URL, que contém a senha do banco) e avisa se ela estiver faltando.
3. `npm run test:remote` cria dois usuários temporários, verifica o isolamento e apaga os usuários no fim. Sem `.env.test`, a suíte aparece como *skipped*.

Para produção: `npx supabase link --project-ref <ref de produção>` e depois `npm run db:push:prod`.

### Variáveis de ambiente

| Variável | Onde fica | Para quê |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Variáveis do repositório (Actions → Variables), lidas no build do deploy | O app fala com a produção. Sem elas, o build abre só a tela de entrar e não sincroniza. |
| `VITE_TURNSTILE_SITE_KEY` | Idem | Captcha do cadastro. Vazia, o cadastro não mostra captcha. |
| `TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY`, `TEST_SUPABASE_SERVICE_KEY`, `TEST_DB_URL` | Só em `.env.test` (ignorado pelo git) | Testes contra o projeto de teste. |

A chave *service role* só existe em `.env.test` e nos *secrets* do painel. Nunca recebe o prefixo `VITE_`, porque tudo com esse prefixo vai para dentro do app publicado.

### Testes

| Comando | O que roda | Rede |
|---|---|---|
| `npm test` | Unitários (jsdom) e regras do banco | Não |
| `npm run test:db` | Só as migrações no Postgres em memória (PGlite) | Não |
| `npm run test:e2e` | Playwright no build local, com um Supabase inalcançável (o app roda como num aparelho sem sessão) | Não |
| `npm run test:remote` | Isolamento entre usuários e sincronização de ida e volta no projeto de teste | Sim, `.env.test` |
| `npm run test:e2e:remote` | Criar conta, treinar offline, sincronizar e abrir num segundo aparelho, no navegador, contra o projeto de teste (build em `dist-remote`, porta 4174) | Sim, `.env.test` |

Sem `.env.test`, os dois últimos aparecem como *skipped*. Para o `test:e2e:remote`, o projeto de teste deve estar sem captcha; se pedir confirmação de e-mail, o teste confirma pela chave *service role*.

`npm run gen:catalog` regenera o catálogo de exercícios e os treinos iniciais (migração `0002_catalog.sql` e `tests/fixtures/starter.json`) a partir dos treinos em `src/domain/workouts.ts` e dos catálogos de idioma.

## Contas e e-mails

Os e-mails de confirmação e de nova senha ficam em `supabase/templates/` e escolhem o idioma pelo `locale` gravado no cadastro (pt-BR quando falta). A configuração do Auth está em `supabase/config.jsonc`: URL do site, redirecionamentos locais, confirmação de e-mail obrigatória e senha com pelo menos 8 caracteres.

Para aplicar na produção, com o painel do Supabase aberto:

1. `npx supabase link --project-ref <ref de produção>` e `npx supabase config push`. Se a CLI não enviar os modelos, cole o HTML de cada arquivo em Authentication → Email Templates, com os assuntos que estão no `config.jsonc`.
2. **SMTP:** em Authentication → SMTP, use o Resend (`smtp.resend.com`, porta 465, usuário `resend`, senha = chave de API) com um remetente do domínio verificado. Enquanto não houver domínio, vale o e-mail embutido do Supabase, que envia poucos e-mails por hora: cadastros e pedidos de nova senha além disso falham com "Muitas tentativas".
3. **Captcha:** em Authentication → Bot protection, ative o Turnstile com a *secret key*. A *site key* vai na variável de repositório `VITE_TURNSTILE_SITE_KEY` (Settings → Secrets and variables → Actions → Variables), junto com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
4. **URL Configuration:** confira o *Site URL* (`https://charleshgps.github.io/overload/`) e as URLs de redirecionamento.
5. Teste: crie uma conta com o app em inglês e outra em espanhol e confira o idioma dos e-mails recebidos.
