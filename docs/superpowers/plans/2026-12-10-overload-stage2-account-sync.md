# Overload etapa 2: conta e sincronização (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trocar o bloqueio local por contas reais no Supabase, guardar os dados no IndexedDB do aparelho e sincronizá-los com o servidor, com os treinos A, B, C, Casa 1 e Casa 2 virando dados copiados para cada conta nova.

**Architecture:** O app continua *local-first*. A tela lê de um store em memória carregado do IndexedDB, e toda gravação vai para o IndexedDB marcada como pendente. Um motor de sincronização genérico (sem conhecimento de treino) envia os pendentes ao Supabase em lotes e baixa as mudanças pelo cursor `server_updated_at`. Os conflitos são decididos pela edição mais recente (`updated_at`), com uma checagem do lado do banco. O banco é versionado em `supabase/migrations/`. Os testes de SQL rodam localmente no PGlite, e os testes de isolamento rodam num segundo projeto Supabase só de testes.

**Tech Stack:** Vite, TypeScript estrito, Vitest, Playwright, `@supabase/supabase-js` (versão principal atual), `idb`, `uuid` (v5), `@electric-sql/pglite` e `fake-indexeddb` (só nos testes), CLI `supabase` via npm (sem Docker), Cloudflare Turnstile, Resend (SMTP).

**Spec:** `docs/superpowers/specs/2026-12-10-overload-backend-design.md` (seções 2 a 6, 8, 9, 11 e 14). Plano anterior: `docs/superpowers/plans/2026-12-10-overload-stage1-base.md`.

**Decisões do Charles para esta etapa (2026-12-10):**
- Os treinos viram dados já nesta etapa: todas as tabelas do núcleo existem, e os 5 treinos são copiados para cada conta nova. A etapa 3 só acrescenta as telas do editor.
- Os testes de isolamento rodam num **segundo projeto Supabase gratuito**, só de testes. Os testes rápidos de SQL usam o PGlite.
- O login com Google fica **para depois**. Esta etapa entrega e-mail com senha, confirmação e recuperação por e-mail.
- **Ficam de fora:** o backup semanal e a exclusão de conta. Também fica de fora a escolha entre kg e lb (spec, seção 8): a coluna `profiles.weight_unit` já é criada com padrão `kg`, e a tela de escolha vem com as Configurações da etapa 3. Risco aceito: sem a rotina semanal, o projeto gratuito pausa após uma semana sem uso (ver "Riscos" no fim).

## Pré-requisitos (ação do Charles, antes da Task 3)

1. Criar dois projetos no Supabase, ambos na região **São Paulo (sa-east-1)**: `overload` (produção) e `overload-test` (testes).
2. No projeto de **teste**, desligar em Authentication: a confirmação de e-mail ("Confirm email") e a proteção contra robôs (captcha).
3. Anotar e guardar fora do repositório:
   - de cada projeto: o *project ref*, a URL e a chave pública (*publishable/anon*);
   - do projeto de teste: também a chave *service role* e a senha do banco.
4. **E-mail:** a conta no Resend só envia para endereços quaisquer depois que um **domínio próprio** é verificado. Sem domínio, ela só envia para o e-mail do dono da conta. Decidir entre:
   - registrar um domínio (`.com.br` custa cerca de R$ 40 por ano);
   - usar por enquanto o e-mail embutido do Supabase, que tem limite baixo e serve só para o beta.

   Limites do plano gratuito do Resend, conferidos em 2026-12-10: 100 e-mails por dia e 3.000 por mês.
5. **Cloudflare Turnstile:** criar um site para `charleshgps.github.io` e anotar a *site key* (pública) e a *secret key*.

## Global Constraints

- Tudo da etapa 1 continua valendo:
  - identificadores e comentários em inglês;
  - nenhum texto visível fora de `src/i18n/`;
  - pt-BR, en e es, com as mesmas chaves nos três;
  - TypeScript `strict` sem `any`;
  - identidade visual inalterada;
  - endereço `https://charleshgps.github.io/overload/`, com `base` `/overload/`.
- **Nomes do banco** em inglês, minúsculas e com sublinhado, sem aspas.
- **Colunas comuns** de toda tabela de usuário: `id` (uuid gerado no cliente), `user_id`, `created_at`, `updated_at` (hora do cliente, decide conflitos), `server_updated_at` (hora do servidor, preenchida por gatilho; é o cursor) e `deleted_at` (exclusão lógica).
- **A chave *service role* nunca vai para o app** nem para variáveis `VITE_*`. No app só entram:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - `VITE_TURNSTILE_SITE_KEY`
- **Regras por linha:**
  - tabelas de usuário: leitura e escrita só quando `user_id = auth.uid()` (em `profiles`, `id = auth.uid()`);
  - catálogo: leitura para qualquer usuário logado; escrita só nas linhas próprias.
  - O cliente nunca apaga linhas: apagar é preencher `deleted_at`.
- **Validação no banco:**
  - carga de 0 a 1000 kg e repetições de 0 a 1000;
  - textos com tamanho máximo;
  - valores permitidos para `locale` (`pt-BR`, `en`, `es`), `mode` (`full`, `short`, `alt`), `location` (`gym`, `home`), `unit` (`kg`, `s`) e `weight_unit` (`kg`, `lb`).
- **Conflitos:** vale o `updated_at` mais recente por linha, inclusive para exclusões. O peso da manhã tem uma linha por usuário e dia.
- **Offline:**
  - o primeiro login exige internet;
  - depois, o app abre e grava offline mesmo com a sessão vencida, e só pede novo login para sincronizar;
  - os pendentes sobrevivem a fechar o app.
- **Indicador de sincronização:** "Sincronizado", "N pendentes" ou "Offline", mais os estados de falha e de "entre de novo".
- **Dados existentes:**
  - o app oferece trazer o `localStorage['treino-roxo']` para a conta no primeiro login;
  - a importação do backup antigo (`app: "treino-roxo"`, `v: 1`) continua aceita e alimenta a fila.
- **Os e-mails de confirmação e de recuperação existem nos três idiomas,** escolhidos pelo `locale` gravado nos metadados do cadastro.

## Review Focus

1. **Dois aparelhos gravam o mesmo dia offline** (peso, sessão ou série). Esperado: as duas gravações viram a mesma linha, e vale a mais recente, sem erro de chave duplicada. Testes: `deterministic ids` (Task 4) e `two devices same day converge` (Task 9).
2. **Um envio atrasado traz uma edição mais antiga do que a que está no servidor.** Esperado: o servidor mantém a mais nova, e o aparelho que enviou recebe a mais nova na próxima baixa. Testes: `older update is ignored` (Task 1) e `stale local edit loses to newer remote` (Task 9).
3. **A sincronização cai no meio (rede, aba fechada, erro 500).** Esperado: as linhas continuam pendentes, o cursor não avança além do que foi gravado, e uma nova tentativa sai com espera crescente, sem travar a tela. Testes: `push failure keeps rows pending and backs off` e `cursor only advances after apply` (Task 9).
4. **Muitas linhas com o mesmo `server_updated_at` e uma baixa em páginas.** Esperado: nenhuma linha é pulada nem repetida. Teste: `pagination with equal timestamps` (Task 9).
5. **A sessão vence offline, ou o backup antigo traz treinos e exercícios que não existem mais na conta.** Esperado: o app abre e grava normalmente, e a importação traz o que reconhece e informa quantos registros ficaram de fora, sem quebrar. Testes: `opens offline with an expired session` (Task 11) e `reports unmapped legacy sets` (Task 4).

---

## File Structure

```
supabase/
  config.toml                  projeto da CLI e modelos de e-mail
  migrations/0001_core.sql     tabelas, restrições, gatilhos e regras por linha
  migrations/0002_catalog.sql  catálogo, traduções, treinos iniciais, cadastro (GERADO)
  templates/*.html             e-mails de confirmação e recuperação (3 idiomas)
scripts/gen-catalog.ts         gera 0002_catalog.sql e tests/fixtures/starter.json
src/
  auth/client.ts               cliente Supabase (URL e chave pública)
  auth/session.ts              porta de entrada: logado neste aparelho? sair
  auth/screens.ts              entrar, criar conta, esqueci a senha, nova senha
  auth/turnstile.ts            widget do captcha
  db/local.ts                  IndexedDB: tabelas, pendentes, cursores, meta
  db/rows.ts                   tipos das linhas (iguais às colunas do banco)
  db/ids.ts                    ids determinísticos (uuid v5)
  sync/engine.ts               fila, envio, baixa, cursor, conflito, espera
  sync/supabase-remote.ts      implementação do Remote com supabase-js
  sync/scheduler.ts            quando sincronizar
  store/data.ts                store em memória, consultas e gravações
  legacy/days.ts               formato antigo (localStorage e backup v1) e conversão
  features/sync/status.ts      indicador de sincronização
  features/sync/import-prompt.ts  "Trazer os dados deste aparelho?"
  (features/treino, evolucao, plano passam a usar store/data.ts)
tests/db/                      SQL no PGlite (vitest, ambiente node)
tests/remote/                  isolamento no projeto de testes (só com variáveis de ambiente)
tests/fixtures/starter.json    catálogo e treinos iniciais (GERADO)
tests/e2e/fixtures.ts          "aparelho já logado" semeado no IndexedDB
```

Removidos nesta etapa:
- `src/features/auth-local/lock.ts` e `tests/unit/lock.test.ts`, substituídos pela conta;
- `src/store/days.ts`, cuja leitura do formato antigo vai para `src/legacy/days.ts`.

`src/domain/workouts.ts` deixa de ser lido pela tela e vira só a fonte do gerador de catálogo.

---

### Task 1: Ferramentas do banco e esquema do núcleo

**Files:**
- Create: `supabase/config.toml` (via `npx supabase init`), `supabase/migrations/0001_core.sql`, `tests/db/prelude.sql`, `tests/db/harness.ts`, `tests/db/core.test.ts`
- Modify: `package.json`, `vite.config.ts` (incluir `tests/db/**/*.test.ts`), `docs/superpowers/specs/2026-12-10-overload-backend-design.md` (seção 4: registrar os acréscimos abaixo)

**Interfaces:**
- Produces:
  - `createTestDb(): Promise<PGlite>`: aplica `prelude.sql` e todas as migrações em ordem.
  - `asUser<T>(db: PGlite, uid: string, fn: (tx: Transaction) => Promise<T>): Promise<T>`: roda `fn` numa transação com `set local role authenticated` e `request.jwt.claims = {"sub": uid}`.
  - `addAuthUser(db, uid, meta?: Record<string, unknown>)`: insere em `auth.users`.

Tabelas de `0001_core.sql`:

| Tabela | Colunas além das comuns | Restrições |
|---|---|---|
| `profiles` | `id` = id do login (sem `user_id`), `display_name`, `locale`, `weight_unit`, `consent_at`, `terms_version` | `display_name` ≤ 60, `terms_version` ≤ 20, `locale` e `weight_unit` nos valores permitidos (`weight_unit` padrão `kg`) |
| `exercises` | `owner_id` (nulo = catálogo do app), `slug`, `name`, `muscle_group`, `unit` | `slug` único entre os do app, `name` ≤ 80, `muscle_group` ≤ 40, `unit` em (`kg`, `s`) |
| `exercise_translations` | `exercise_id`, `locale`, `name`, `instructions` | único (`exercise_id`, `locale`), `name` ≤ 80, `instructions` ≤ 2000 |
| `workouts` | `name`, `focus`, `weekday`, `location`, `position`, `archived`, **`template_code`** | `name` de 1 a 60, `focus` ≤ 120, `weekday` de 0 a 6 ou nulo, `template_code` em (`A`, `B`, `C`, `H1`, `H2`) ou nulo |
| `workout_exercises` | `workout_id`, `exercise_id`, `sets_count`, `rep_min`, `rep_max`, `rest_s`, `is_core`, `substitute_id`, `position` | `sets_count` de 1 a 20, 0 ≤ `rep_min` ≤ `rep_max` ≤ 1000, `rest_s` de 0 a 3600 |
| `sessions` | `date`, `workout_id`, `mode`, `completed_at` | único (`user_id`, `date`) |
| `set_logs` | `session_id`, `workout_exercise_id`, **`exercise_id`**, `set_number`, `kg`, `reps`, `done` | `set_number` de 1 a 20, `kg` `numeric(6,2)` de 0 a 1000 ou nulo, `reps` inteiro de 0 a 1000 ou nulo, único (`session_id`, `workout_exercise_id`, `exercise_id`, `set_number`) |
| `body_weights` | `date`, `kg` | `kg` > 0 e ≤ 1000, único (`user_id`, `date`) |

Os catálogos (`exercises`, `exercise_translations`) e `profiles` também têm `updated_at`, `server_updated_at` e `deleted_at`, para sincronizar pelo mesmo motor.

Acréscimos ao spec (registrar na seção 4):
- **`set_logs.exercise_id`:** o exercício de fato feito. Ele é o substituto no modo `alt` e mantém o histórico por exercício entre treinos, como o app atual faz ("Supino reto" é o mesmo em A e C).
- **`workouts.template_code`:** de qual treino inicial a linha veio. Liga o formato antigo na importação.
- **`exercise_translations.id`:** coluna uuid, para que todas as tabelas sincronizem pela mesma chave.

Gatilhos e funções (todos em `0001_core.sql`):
- **`set_server_updated_at`** (BEFORE INSERT OR UPDATE, em todas as tabelas acima): `server_updated_at := clock_timestamp()`. Num UPDATE, recusa a troca de `user_id` (ou de `owner_id`).
- **`keep_newest`** (BEFORE UPDATE, em todas): se `new.updated_at < old.updated_at`, devolve `NULL`, o que descarta a alteração sem erro.
- **`check_same_owner`** (BEFORE INSERT OR UPDATE):
  - `workout_exercises.workout_id`, `sessions.workout_id` e `set_logs.session_id`/`workout_exercise_id` precisam ser do mesmo `user_id`;
  - `exercise_id` e `substitute_id` precisam ser do catálogo (`owner_id` nulo) ou do próprio usuário;
  - senão, lança a exceção `foreign row of another user`.
- **`enforce_limits`** (BEFORE INSERT), contando só as linhas sem `deleted_at`:
  - no máximo 30 treinos por usuário;
  - no máximo 300 exercícios próprios;
  - no máximo 200 séries por sessão;
  - senão, lança `limit reached: <table>`.
- **Regras por linha** (`enable row level security` em todas):
  - SELECT, INSERT e UPDATE para `authenticated` com `user_id = auth.uid()` (em `profiles`, `id`);
  - catálogo: SELECT de `owner_id is null or owner_id = auth.uid()`, INSERT e UPDATE só com `owner_id = auth.uid()`;
  - traduções: SELECT para todos os logados, sem escrita pelo cliente;
  - nenhuma regra de DELETE;
  - `grant select, insert, update` explícito para `authenticated`.

`tests/db/prelude.sql`: só para o PGlite. Cria:
- os papéis `anon`, `authenticated` e `service_role` (sem login);
- o esquema `auth` e a tabela `auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}')`;
- `auth.uid()`, que lê `current_setting('request.jwt.claims', true)::json->>'sub'`, igual ao Supabase.

- [ ] **Step 1: Instalar ferramentas**

```bash
npm install -D supabase @electric-sql/pglite
npx supabase init   # cria supabase/config.toml; responder "não" para configurações do VS Code
npm pkg set scripts.test:db="vitest run tests/db"
```

Em `vite.config.ts`, `test.include` passa a ser `['tests/unit/**/*.test.ts', 'tests/db/**/*.test.ts']`, e cada arquivo de `tests/db/` começa com `// @vitest-environment node`.

- [ ] **Step 2: Escrever os testes que falham (`tests/db/core.test.ts`)**

```ts
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
// beforeEach: db = await createTestDb(); addAuthUser(db, A); addAuthUser(db, B)

it('rls: a user cannot read or change another user rows', async () => {
  await asUser(db, A, (tx) => tx.query(`insert into body_weights (id,user_id,date,kg,updated_at) values ($1,$2,'2026-12-07',99.4,now())`, [W1, A]));
  expect((await asUser(db, B, (tx) => tx.query('select * from body_weights'))).rows).toHaveLength(0);
  await asUser(db, B, (tx) => tx.query(`update body_weights set kg = 1 where id = $1`, [W1]));
  expect((await db.query('select kg from body_weights where id=$1', [W1])).rows[0].kg).toBe('99.40');
  await expect(asUser(db, B, (tx) => tx.query(`insert into body_weights (id,user_id,date,kg,updated_at) values ($1,$2,'2026-12-08',1,now())`, [W2, A]))).rejects.toThrow();
});
it('rls: no delete for clients', /* B tenta DELETE das próprias linhas: 0 linhas apagadas */);
it('older update is ignored', /* update com updated_at menor que o atual não muda kg; igual ou maior muda */);
it('server_updated_at is set by the server on every write', /* insert com server_updated_at '2000-01-01' grava a hora do servidor; update a aumenta */);
it('user_id cannot be changed', /* update de user_id lança erro */);
it('check constraints', /* kg 1001, reps -1, mode 'cheia', locale 'fr', weekday 7 e name com 61 letras são recusados */);
it('check_same_owner blocks references to another user rows', /* sessão de B apontando para treino de A lança 'foreign row of another user' */);
it('limits: 31st workout is refused', /* 30 inserts ok, o 31º lança 'limit reached: workouts'; um apagado (deleted_at) não conta */);
```

- [ ] **Step 3: Rodar e ver falhar.** Run: `npm run test:db`. Expected: FAIL, porque `0001_core.sql` ainda não existe.

- [ ] **Step 4: Escrever `supabase/migrations/0001_core.sql`, `tests/db/prelude.sql` e `tests/db/harness.ts`** conforme as tabelas e os gatilhos acima.

- [ ] **Step 5: Rodar e ver passar.** Run: `npm run test:db && npm test`. Expected: PASS.

- [ ] **Step 6: Registrar os acréscimos na seção 4 do spec e fazer o commit**

```bash
git add supabase tests/db package.json package-lock.json vite.config.ts docs/superpowers/specs
git commit -m "feat(db): esquema do núcleo com regras por linha, conflitos e limites"
```

---

### Task 2: Catálogo, treinos iniciais e cadastro

**Files:**
- Create: `scripts/gen-catalog.ts`, `supabase/migrations/0002_catalog.sql` (gerado), `tests/fixtures/starter.json` (gerado), `tests/db/catalog.test.ts`
- Modify: `package.json` (`scripts.gen:catalog`)

**Interfaces:**
- Consumes: `WORKOUTS`, `restSeconds` de `src/domain/workouts.ts`; chaves `ex.*` e `workout.*` dos três catálogos.
- Produces:
  - **Exercícios do app:** um por chave do app atual, ou seja, cada `id` e cada substituto `<id>_a`. O `slug` é essa chave (`sup`, `sup_a`, `c_pra`), e o `unit` é `kg` para `reps` e `s` para segundos. As traduções nos três idiomas vêm de `ex.<id>` e `ex.<id>.alt`.
  - **Tabelas internas `starter_workouts` e `starter_workout_exercises`:** guardam os nomes e focos em `jsonb` por idioma. Têm RLS ligada e nenhuma regra, então o cliente não as lê.
  - **`seed_starter_workouts(p_user uuid, p_locale text)`** (security definer): copia os 5 treinos com:
    - `template_code`;
    - `weekday` (A=1, H1=2, B=3, H2=4, C=5);
    - `location`;
    - `position` de 0 a 4;
    - nome e foco no idioma, com reserva `en`;
    - os exercícios na ordem, com `rest_s = restSeconds(rest)`, `is_core` e `substitute_id` (o exercício `<id>_a`, quando existe).
  - **Gatilho `on_auth_user_created`** (AFTER INSERT em `auth.users`, security definer): cria `profiles` e chama `seed_starter_workouts`. Os valores vêm de `raw_user_meta_data`:
    - `locale` (fora da lista vira `en`);
    - `consent_at` (texto ISO);
    - `terms_version`.
  - **`tests/fixtures/starter.json`:** `{ exercises, exercise_translations, workouts, workout_exercises }` para o usuário de teste `00000000-0000-4000-8000-0000000000e2` em pt-BR, com ids fixos. A Task 11 usa esse arquivo para semear o aparelho nos testes de tela.

- [ ] **Step 1: Escrever os testes que falham (`tests/db/catalog.test.ts`)**

```ts
it('signup creates the profile and copies the five workouts in the user language', async () => {
  await addAuthUser(db, A, { locale: 'es', consent_at: '2026-12-10T12:00:00Z', terms_version: '0' });
  const p = (await db.query('select locale, consent_at, terms_version from profiles where id=$1', [A])).rows[0];
  expect(p.locale).toBe('es');
  expect(p.terms_version).toBe('0');
  const w = (await db.query('select name, template_code, weekday, location from workouts where user_id=$1 order by position', [A])).rows;
  expect(w.map((r) => r.template_code)).toEqual(['A', 'B', 'C', 'H1', 'H2']);
  expect(w[0].name).toBe('Entrenamiento A');
  expect(w.map((r) => r.weekday)).toEqual([1, 3, 5, 2, 4]);
});
it('unknown locale falls back to en', /* locale 'fr' => profile 'en', treino 'Workout A' */);
it('starter exercises match the app catalog', async () => {
  // Treino A: 7 exercícios na ordem sup, rem, agach, flex, elat, tpul, abd; sup: 4 séries, 6–10, rest_s 150, is_core, substituto 'sup_a'
});
it('catalog is readable by any signed-in user, translations in three languages', /* B lê o exercício 'sup' e 3 traduções; 'Supino reto' / 'Bench press' / 'Press de banca' */);
it('a user cannot write to the app catalog', /* update de exercises do app como A afeta 0 linhas */);
it('generated fixture equals what the database seeds', async () => {
  // addAuthUser(db, FIXTURE_USER, { locale: 'pt-BR' }); comparar nome, ordem, séries, faixas, rest_s, is_core e slugs dos exercícios
  // com tests/fixtures/starter.json (ignorando ids, created_at, updated_at e server_updated_at)
});
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npm run test:db`. Expected: FAIL.

- [ ] **Step 3: Implementar `scripts/gen-catalog.ts`.** Roda com `node --experimental-strip-types scripts/gen-catalog.ts` (`npm run gen:catalog`) e gera os dois arquivos de forma determinística, ou seja, a mesma entrada produz o mesmo arquivo. Os ids do catálogo do app são uuid v5 do `slug`, com o namespace da Task 4. Os textos usam `'...'` com aspas simples dobradas. O SQL gerado começa com `-- GENERATED by scripts/gen-catalog.ts; do not edit`.

- [ ] **Step 4: Rodar e ver passar.** Run: `npm run gen:catalog && npm run test:db`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts supabase/migrations/0002_catalog.sql tests package.json
git commit -m "feat(db): catálogo traduzido e treinos iniciais copiados no cadastro"
```

---

### Task 3: Projeto de testes e isolamento no banco real

**Files:**
- Create: `tests/remote/isolation.test.ts`, `tests/remote/env.ts`, `vitest.remote.config.ts`, `.env.test.example`
- Modify: `package.json`, `.gitignore` (`.env*` exceto `.env.test.example`), `README.md` (seção "Banco de dados")

**Interfaces:**
- Consumes: as migrações das Tasks 1 e 2.
- Produces:
  - `npm run db:push:test` = `supabase db push --db-url "$TEST_DB_URL"`;
  - `npm run db:push:prod` = `supabase db push --linked`, depois de `npx supabase link --project-ref <ref de produção>`;
  - `npm run test:remote` = `vitest run --config vitest.remote.config.ts`;
  - `remoteEnv(): { url: string; anonKey: string; serviceKey: string } | null`: devolve `null` quando faltam `TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY` ou `TEST_SUPABASE_SERVICE_KEY`. Nesse caso, a suíte inteira é pulada com `describe.skipIf`.

Os segredos ficam em `.env.test`, fora do git e carregados com `dotenv` (`npm install -D dotenv`) só nos testes. Não usar o prefixo `VITE_`.

- [ ] **Step 1: Escrever o teste (`tests/remote/isolation.test.ts`)**

O `beforeAll` cria dois usuários com a chave *service role* (`auth.admin.createUser` com `email_confirm: true` e `user_metadata: { locale: 'pt-BR' }`) e faz login com cada um num cliente com a chave pública. O `afterAll` apaga os dois com `auth.admin.deleteUser`.

```ts
it('each user sees only their own workouts', /* cada um vê 5 treinos e nenhum id do outro */);
it('a user cannot read, update or insert rows of another user', /* select por id do outro: 0 linhas; update: 0 linhas; insert com user_id do outro: erro */);
it('a user cannot reference another user workout in a session', /* erro 'foreign row of another user' */);
it('client cannot delete rows', /* delete das próprias linhas: nada apagado */);
it('upsert keeps the newest updated_at', /* dois upserts do mesmo id; o mais antigo enviado por último não muda o valor */);
it('the service role key is not in the built app', /* lê dist/assets/*.js depois de npm run build e confirma que o valor de TEST_SUPABASE_SERVICE_KEY não aparece */);
```

- [ ] **Step 2: Rodar contra o projeto de teste ainda vazio.** Run: `npm run test:remote`. Expected: FAIL, porque as tabelas não existem.

- [ ] **Step 3: Aplicar as migrações no projeto de teste.** Run: `npm run db:push:test`. Expected: aplica `0001_core` e `0002_catalog` sem erro.

- [ ] **Step 4: Rodar de novo.** Run: `npm run test:remote`. Expected: PASS. Sem `.env.test`, a suíte aparece como *skipped*.

- [ ] **Step 5: Documentar no README** como preencher `.env.test` e rodar os testes contra o projeto de teste. Fazer o commit:

```bash
git add tests/remote vitest.remote.config.ts .env.test.example .gitignore package.json package-lock.json README.md
git commit -m "test(db): isolamento entre usuários no projeto Supabase de testes"
```

---

### Task 4: Ids determinísticos e conversão do formato antigo

**Files:**
- Create: `src/db/rows.ts`, `src/db/ids.ts`, `src/legacy/days.ts`, `tests/unit/legacy.test.ts`, `tests/unit/ids.test.ts`
- Modify: mover `normalizeDay`, `parseBackup`, `STORAGE_KEY` e os tipos antigos de `src/store/days.ts` e `src/domain/types.ts` para `src/legacy/days.ts`. `src/store/days.ts` é apagado na Task 6.

**Interfaces:**
- Produces (`src/db/rows.ts`): um tipo por tabela, com os nomes das colunas exatamente como no banco (`snake_case`), datas como `string` ISO e `kg` como `number | null`:
  - `ProfileRow`, `ExerciseRow`, `ExerciseTranslationRow`, `WorkoutRow`, `WorkoutExerciseRow`, `SessionRow`, `SetLogRow`, `BodyWeightRow`;
  - `type TableName = 'profiles' | 'exercises' | 'exercise_translations' | 'workouts' | 'workout_exercises' | 'sessions' | 'set_logs' | 'body_weights'`;
  - `type AnyRow = { id: string; updated_at: string; server_updated_at?: string; deleted_at?: string | null } & Record<string, unknown>`.
- Produces (`src/db/ids.ts`), com `NAMESPACE = '3b8e5d0a-6f43-4c2e-9d1b-7a5c0f2e8b91'`:
  - `catalogExerciseId(slug: string): string` = `uuidv5('exercise:' + slug, NAMESPACE)`;
  - `sessionId(userId: string, date: IsoDate): string` = `uuidv5(\`session:${userId}:${date}\`, NAMESPACE)`;
  - `bodyWeightId(userId: string, date: IsoDate): string` = `uuidv5(\`weight:${userId}:${date}\`, NAMESPACE)`;
  - `setLogId(sessionId: string, workoutExerciseId: string, exerciseId: string, setNumber: number): string`;
  - `newId(): string` = `crypto.randomUUID()`.
- Produces (`src/legacy/days.ts`):
  - os tipos antigos `LegacyDays` e `LegacyDayRecord`;
  - `readLegacyStorage(): LegacyDays | null` (de `localStorage['treino-roxo']`);
  - `parseLegacyBackup(text: string): LegacyDays` (lança `Error('invalid-backup')`);
  - `legacyToRows(days: LegacyDays, ctx: LegacyContext, now: string): { rows: Partial<Record<TableName, AnyRow[]>>; unmapped: number }`, com `interface LegacyContext { userId: string; workoutsByCode: Record<string, WorkoutRow>; workoutExercises: WorkoutExerciseRow[]; exercisesBySlug: Record<string, ExerciseRow> }`.

Regras de `legacyToRows`:
- **`peso`** vira `body_weights`.
- **Um dia com `wid`, `mode`, `sets` ou `fin`** vira uma `sessions`:
  - `workout_id` é o treino com `template_code = wid`, ou o do dia da semana quando o dia não tem `wid`;
  - `mode` passa por `normalizeMode`;
  - `completed_at` vem de `fin`.
- **Cada série** vira um `set_logs`:
  - a chave `X` liga ao `workout_exercises` do treino cujo exercício tem `slug` X, com `exercise_id` sendo esse exercício;
  - a chave `X_a` liga ao `workout_exercises` cujo `substitute_id` tem `slug` `X_a`, com `exercise_id` sendo o substituto;
  - `set_number` = índice + 1, `done` = `ok`;
  - posições vazias (`{}`) não geram linha.
- **Séries cujo treino ou exercício não se encontra** contam em `unmapped` e não geram linha.
- **Todas as linhas** saem com ids determinísticos, `updated_at = now` e `user_id`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('deterministic ids', () => {
  expect(sessionId(U, '2026-12-07')).toBe(sessionId(U, '2026-12-07'));
  expect(sessionId(U, '2026-12-07')).not.toBe(sessionId(U, '2026-12-08'));
  expect(sessionId(U, '2026-12-07')).toMatch(/^[0-9a-f-]{36}$/);
  expect(catalogExerciseId('sup')).not.toBe(catalogExerciseId('sup_a'));
});
it('converts weight, session, sets and completion', /* dia A com peso 99,4, sup [60×8 ok, 60×7 não] e fin: 1 body_weight, 1 session (completed_at), 2 set_logs (done true/false) */);
it('maps legacy modes and substitute keys', /* mode 'cheia' => 'alt'; chave 'pux_a' no treino B => exercise_id do slug 'pux_a', workout_exercise de 'pux' */);
it('uses the weekday workout when the day has no wid', /* segunda sem wid => treino com template_code 'A' */);
it('reports unmapped legacy sets', /* chave 'xyz' e wid 'Z' => unmapped 2, nenhuma linha para elas, sem exceção */);
it('keeps accepting legacy backups and rejects others', /* parseLegacyBackup: app 'other' => invalid-backup; markup em kg vira null */);
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npx vitest run tests/unit/legacy.test.ts tests/unit/ids.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar.** Instalar com `npm install uuid` (o pacote traz os próprios tipos). Escrever `rows.ts`, `ids.ts` e `legacy/days.ts`. Os testes de `tests/unit/store.test.ts` sobre `normalizeDay` e `parseBackup` passam a importar de `src/legacy/days.ts`.

- [ ] **Step 4: Rodar e ver passar.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit** (`feat: ids determinísticos e conversão do formato antigo`).

---

### Task 5: Banco local no IndexedDB

**Files:**
- Create: `src/db/local.ts`, `tests/unit/local-db.test.ts`
- Modify: `package.json` (`idb`; `fake-indexeddb` como dependência de desenvolvimento)

**Interfaces:**
- Consumes: `TableName`, `AnyRow`.
- Produces (`src/db/local.ts`), com o banco `overload` na versão 1:
  - um *object store* por `TableName`, com `keyPath: 'id'` e índice `dirty` na coluna `_dirty` (0 ou 1);
  - o store `meta`, chave e valor.

```ts
export type LocalRow = AnyRow & { _dirty: 0 | 1 };
export interface LocalDb {
  all(table: TableName): Promise<LocalRow[]>;
  put(table: TableName, rows: AnyRow[]): Promise<void>;          // grava como pendente (_dirty 1)
  dirty(table: TableName): Promise<LocalRow[]>;
  markClean(table: TableName, rows: AnyRow[]): Promise<void>;     // só limpa se o updated_at guardado ainda for o mesmo
  applyRemote(table: TableName, rows: AnyRow[]): Promise<number>; // vence o mais recente; devolve quantas linhas mudaram
  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
  pendingCount(): Promise<number>;
  clear(): Promise<void>;                                         // apaga tudo (sair e apagar dados)
}
export function openLocalDb(name?: string): Promise<LocalDb>;
```

Regra de `applyRemote`, por linha:
- se a local está pendente e tem `updated_at` maior que a remota, fica a local;
- senão, grava a remota com `_dirty: 0`.

As chaves de meta usadas no app:
- `cursor:<table>` (`{ at: string; id: string }`);
- `userId`;
- `legacyImport` (`'done' | 'dismissed'`).

- [ ] **Step 1: Escrever os testes que falham** (`import 'fake-indexeddb/auto'` no topo; nome de banco novo por teste)

```ts
it('put marks rows pending and counts them', /* put 2 linhas em sessions => dirty(sessions) 2, pendingCount 2 */);
it('markClean keeps rows edited after the push started', /* put v1; lê dirty; put v2 (updated_at maior); markClean([v1]) => ainda pendente */);
it('applyRemote keeps a newer pending local edit', /* local pendente 12:00, remota 11:00 => fica a local, devolve 0 */);
it('applyRemote overwrites older or clean local rows', /* local limpa 12:00, remota 11:00 => vale a remota (o servidor manda); local pendente 10:00, remota 11:00 => vale a remota */);
it('meta round-trip and clear', /* setMeta('cursor:sessions', {...}) => getMeta igual; clear() => all() vazio e meta vazio */);
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npx vitest run tests/unit/local-db.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar com `idb`.**

- [ ] **Step 4: Rodar e ver passar.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit** (`feat(db): banco local no IndexedDB com pendentes e cursores`).

---

### Task 6: Store em memória, consultas e gravações

**Files:**
- Create: `src/store/data.ts`, `tests/unit/data.test.ts`
- Modify: `src/domain/types.ts` (tipos novos abaixo), `src/domain/workouts.ts` (sai `listExercises`; ficam `WORKOUTS` e `restSeconds` para o gerador)
- Mantém: `src/store/days.ts` continua até a Task 7, que troca as telas e o apaga junto com `tests/unit/store.test.ts` (o que sobrou dele foi para `legacy.test.ts` na Task 4).

**Interfaces:**
- Consumes: `LocalDb`, ids da Task 4, `getLocale()`.
- Produces (`src/domain/types.ts`):

```ts
export type Mode = 'full' | 'short' | 'alt';
export interface Exercise { id: string; slug: string | null; name: string; unit: 'kg' | 's' }
export interface WorkoutExercise { id: string; exerciseId: string; substituteId: string | null; sets: number; repMin: number; repMax: number; restS: number; isCore: boolean; position: number }
export interface Workout { id: string; name: string; focus: string | null; weekday: number | null; location: 'gym' | 'home'; position: number; templateCode: string | null; exercises: WorkoutExercise[] }
export interface Listed { we: WorkoutExercise; exercise: Exercise; sets: number; key: string } // key = we.id + (alt ? ':alt' : '')
export interface SetLog { kg: number | null; reps: number | null; done: boolean }
export interface Session { id: string; date: IsoDate; workoutId: string | null; mode: Mode; completedAt: number | null }
```

- Produces (`src/store/data.ts`), com as consultas síncronas sobre a memória:

```ts
export async function loadStore(db: LocalDb, userId: string): Promise<void>;
export function workouts(): Workout[];                              // sem deleted_at nem archived, por position
export function workoutById(id: string): Workout | null;
export function exerciseName(e: Exercise): string;                   // nome próprio, ou tradução no idioma atual, reserva en, depois slug
export function workoutFor(date: IsoDate): Workout | null;           // session.workoutId, senão o treino cujo weekday é o do dia
export function sessionOn(date: IsoDate): Session | null;
export function modeFor(w: Workout, date: IsoDate): Mode;            // treinos de casa sempre 'full'
export function listExercises(w: Workout, mode: Mode): Listed[];     // mesmas regras da etapa 1: short filtra isCore e limita a 3 séries; alt troca pelo substituto
export function setsOf(date: IsoDate, l: Listed): (SetLog | undefined)[]; // índice = set_number - 1
export function doneCount(date: IsoDate, l: Listed): number;
export function lastSets(exerciseId: string, before: IsoDate): { date: IsoDate; sets: (SetLog | undefined)[] } | null; // pelo exercício feito, entre treinos
export function bodyWeight(date: IsoDate): number | null;
export function bodyWeightSeries(): [IsoDate, number][];
export function completedDates(): IsoDate[];
export function onChange(fn: () => void): () => void;               // a cada gravação local (o agendador da sync assina)
export function applyRemoteChanges(): Promise<void>;                 // recarrega a memória do IndexedDB depois de uma baixa
export async function saveBodyWeight(date: IsoDate, kg: number): Promise<void>;
export async function chooseWorkout(date: IsoDate, workoutId: string): Promise<void>;
export async function setMode(date: IsoDate, mode: Mode): Promise<void>;
export async function logSet(date: IsoDate, l: Listed, index: number, kg: number | null, reps: number): Promise<void>;
export async function unmarkSet(date: IsoDate, l: Listed, index: number): Promise<void>;
export async function finishSession(date: IsoDate): Promise<void>;
export async function reopenSession(date: IsoDate): Promise<void>;
export async function setProfileLocale(locale: Locale): Promise<void>;
export async function importRows(rows: Partial<Record<TableName, AnyRow[]>>): Promise<number>; // vence o mais recente, como applyRemote, mas marca pendente
```

Detalhes das gravações:
- Toda gravação atualiza a memória na hora (a tela redesenha sem esperar), grava no IndexedDB com `updated_at = new Date().toISOString()` e chama os assinantes de `onChange`.
- **`logSet`** cria a sessão do dia se ela não existir, com `workout_id` do treino do dia e `mode` atual (como o `d.wid = d.wid || w` do legado). Os ids saem da Task 4.
- **`reopenSession`** grava `completed_at = null`.
- **`unmarkSet`** grava `done = false`.

- [ ] **Step 1: Escrever os testes que falham** (com `fake-indexeddb` e o `tests/fixtures/starter.json` semeado no banco local)

```ts
it('picks the weekday workout unless the day chose another', /* 2026-12-07 => 'Treino A'; chooseWorkout(B) => 'Treino B'; sábado => null */);
it('lists exercises by mode', /* A full: 7 slugs sup..abd; short: 5 com sup 3 séries; alt: primeiro exercício slug 'sup_a', key termina em ':alt' */);
it('logSet creates the session and the set with deterministic ids', /* sessionOn(date).id === sessionId(U, date); setsOf()[0] = {kg:60,reps:8,done:true}; linha pendente no IndexedDB */);
it('lastSets follows the performed exercise across workouts', /* série de 'sup' no treino A em 30/11 aparece como última no treino C em 02/12 */);
it('body weight is one row per day', /* saveBodyWeight 2x no mesmo dia => uma linha, último valor */);
it('names follow the current language', /* exerciseName(sup) pt 'Supino reto', en 'Bench press' */);
it('finish and reopen', /* completed_at preenchido e depois null; doneCount não muda */);
it('notifies listeners on every write', /* onChange chamado 1x por gravação */);
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npx vitest run tests/unit/data.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar `src/store/data.ts`.**

- [ ] **Step 4: Rodar e ver passar.** Run: `npx vitest run tests/unit/data.test.ts`. Expected: PASS. Depois, rodar `npm test && npx tsc --noEmit`: tudo verde, porque as telas ainda usam `store/days.ts` até a Task 7.

- [ ] **Step 5: Commit** (`feat: store em memória sobre o IndexedDB`).

---

### Task 7: Tela Treino sobre o store novo

**Files:**
- Modify: `src/features/treino/view.ts`, `src/handlers.ts`, `src/state.ts`, `tests/unit/treino.test.ts`, `tests/unit/ui.test.ts`
- Remove: `src/store/days.ts`, `tests/unit/store.test.ts`

**Interfaces:**
- Consumes: tudo de `src/store/data.ts`.
- Produces:
  - `S` deixa de ter `days`;
  - `S.openEx` e as chaves de `S.curSet` e `S.draft` passam a ser `Listed.key`;
  - `data-k` no HTML passa a levar `Listed.key`;
  - os ids `ex-<key>` continuam;
  - todos os outros `id`, `class` e `data-a` ficam iguais;
  - o seletor "Trocar o treino deste dia" lista `workouts()` com `data-w = workout.id`.

Regras:
- O comportamento é o mesmo da etapa 1: valores sugeridos, dica de progressão, série atual, cronômetro, resumo e recordes. Os testes da etapa 1 em `tests/unit/treino.test.ts` são reescritos para semear o store em vez de `S.days`, mantendo **as mesmas asserções**.
- A dica "suba 5–10%" vale para os exercícios de perna com `slug` em `agach`, `stiff`, `flex` ou `ext`.
- O descanso aparece com `formatRest(restS)` (novo, em `src/ui/format.ts`):
  - menos de 120 s: `"N s"` (por exemplo `90 s`);
  - senão, minutos: `"2 min"`, ou `"2,5 min"` com o separador do idioma.

  Isso substitui o texto livre antigo ("2–3 min"). Registrar a mudança na lista de diferenças.
- Os manipuladores chamam as gravações do store, sem `await` bloqueando a tela, e depois `render()`.

- [ ] **Step 1: Reescrever `tests/unit/treino.test.ts`** semeando o store, com as mesmas asserções da etapa 1, mais estas:

```ts
it('rest label from seconds', /* formatRest(150) pt '2,5 min', en '2.5 min'; formatRest(90) '90 s'; formatRest(120) '2 min' */);
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npx vitest run tests/unit/treino.test.ts`. Expected: FAIL.

- [ ] **Step 3: Portar a tela e os manipuladores.**

- [ ] **Step 4: Rodar e ver passar.** Run: `npm test && npx tsc --noEmit`. Expected: PASS. Os testes de tela do Playwright são refeitos na Task 11.

- [ ] **Step 5: Commit** (`feat: tela Treino sobre os dados sincronizáveis`).

---

### Task 8: Evolução, Plano e backup no formato novo

**Files:**
- Modify: `src/features/evolucao/view.ts`, `src/features/plano/view.ts`, `src/handlers.ts`, `src/i18n/*.json`
- Create: `tests/unit/backup.test.ts`

**Interfaces:**
- Consumes: store da Task 6, `legacyToRows`, `parseLegacyBackup`.
- Produces:
  - `buildBackupV2(rows: Partial<Record<TableName, AnyRow[]>>, now: Date): string`, que gera `{ "app": "overload", "v": 2, "at": "...", "rows": { <table>: [...] } }` só com as linhas do usuário (sem o catálogo do app e sem `_dirty`);
  - `parseAnyBackup(text: string, ctx: LegacyContext, now: string): { rows; unmapped: number }`, que aceita v2 e o legado v1 e lança `Error('invalid-backup')` no resto.

Regras:
- **Evolução:** a tabela de cargas lista os exercícios feitos (por `exercise_id` em `set_logs`), na ordem do primeiro treino em que aparecem.
- **Plano:** monta as tabelas a partir de `workouts()`, mostra o descanso com `formatRest` e mantém o cartão de idioma. O cartão de backup:
  - troca o texto "Os registros ficam só neste iPhone" por `plano.backupTextSynced` ("Seus registros ficam na sua conta e neste aparelho. O arquivo é uma cópia extra.");
  - mantém Exportar e Importar;
  - o botão Sair passa para a Task 11.
- **Importar:** chama `importRows`, mostra `tp('plano.imported', n)` e acrescenta `tp('plano.unmapped', unmapped)` quando há registros de fora.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('v2 backup round-trips user rows only', /* buildBackupV2 => parseAnyBackup => mesmas linhas; sem catálogo do app; sem _dirty */);
it('v1 legacy backup is converted', /* backup antigo com 'curto' e 'pux_a' => sessions e set_logs mapeados */);
it('rejects other files', /* app 'other' => invalid-backup */);
it('evolution lists exercises in workout order', /* vEvol() com séries de rem e sup => linhas na ordem sup, rem */);
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npx vitest run tests/unit/backup.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar,** com as chaves novas nos três idiomas.

- [ ] **Step 4: Rodar e ver passar.** Run: `npm test && npx tsc --noEmit`. Expected: PASS.

- [ ] **Step 5: Commit** (`feat: Evolução, Plano e backup no formato novo`).

---

### Task 9: Motor de sincronização

**Files:**
- Create: `src/sync/engine.ts`, `tests/unit/sync.test.ts`, `tests/unit/fake-remote.ts`

**Interfaces:**
- Consumes: `LocalDb`, `TableName`, `AnyRow`.
- Produces (`src/sync/engine.ts`), sem nenhuma importação de `features/`, `store/` ou `domain/`:

```ts
export interface Cursor { at: string; id: string }
export interface TableSpec { name: TableName; push: boolean }   // ordem = ordem de envio (pais antes dos filhos)
export const TABLES: TableSpec[] = [
  { name: 'profiles', push: true }, { name: 'exercises', push: true }, { name: 'exercise_translations', push: false },
  { name: 'workouts', push: true }, { name: 'workout_exercises', push: true }, { name: 'sessions', push: true },
  { name: 'set_logs', push: true }, { name: 'body_weights', push: true },
];
export interface Remote {
  push(table: TableName, rows: AnyRow[]): Promise<void>;                        // upsert; erro em falha
  pull(table: TableName, after: Cursor | null, limit: number): Promise<AnyRow[]>; // por (server_updated_at, id) crescente
}
export class AuthError extends Error {}
export type SyncState = 'synced' | 'pending' | 'offline' | 'error' | 'auth';
export interface SyncStatus { state: SyncState; pending: number }
export class SyncEngine {
  constructor(local: LocalDb, remote: Remote, opts?: { pageSize?: number; batchSize?: number; isOnline?: () => boolean });
  run(): Promise<SyncStatus>;            // envia todos os pendentes, depois baixa até esgotar; não roda duas vezes ao mesmo tempo
  status(): SyncStatus;
  subscribe(fn: (s: SyncStatus) => void): () => void;
  nextRetryDelay(): number;              // 2 s, 4 s, 8 s ... até 300 s; volta a 2 s após um sucesso
}
```

Regras:
- Envio em lotes de 200. Depois de cada lote aceito, chama `markClean`.
- Baixa em páginas de 500. Depois de `applyRemote` de cada página, grava o cursor `cursor:<table>` = `(server_updated_at, id)` da última linha.
- **Erros:**
  - `AuthError` (o adaptador lança em 401 ou sem sessão) vira o estado `auth`;
  - qualquer outro erro vira `error` e programa uma nova tentativa;
  - `isOnline() === false` vira `offline`, sem tentar.

`tests/unit/fake-remote.ts`: servidor em memória com as mesmas regras do banco:
- carimba `server_updated_at` com um relógio crescente;
- ignora um `updated_at` mais antigo;
- pagina por `(server_updated_at, id)`;
- pode ser programado para falhar nas próximas N chamadas ou para lançar `AuthError`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('pushes pending rows and marks them clean', /* 3 pendentes => remote tem 3; pendingCount 0; status synced */);
it('pulls remote changes and advances the cursor', /* remote com 2 linhas => local tem 2; getMeta('cursor:sessions') = última */);
it('two devices same day converge', /* dois LocalDb, mesma sessionId/bodyWeightId, edições às 12:00 e 12:05; run em ambos duas vezes => os dois têm a das 12:05 */);
it('stale local edit loses to newer remote', /* local pendente 11:00, remote 12:00 => após run, local = 12:00 e não pendente */);
it('push failure keeps rows pending and backs off', /* remote falha 2x => status error, pendingCount 3, nextRetryDelay 2000 depois 4000; terceira run => synced, delay volta a 2000 */);
it('cursor only advances after apply', /* applyRemote lança na 2ª página => cursor = última linha da 1ª página */);
it('pagination with equal timestamps', /* 1.203 linhas com o mesmo server_updated_at, pageSize 500 => local tem 1.203, nenhuma repetida */);
it('parents are pushed before children', /* ordem das chamadas push: workouts antes de workout_exercises, sessions antes de set_logs */);
it('auth error sets state auth and does not retry in a loop', /* AuthError => status auth; nextRetryDelay não é usado */);
it('offline does not call the remote', /* isOnline false => nenhuma chamada; status offline com pending */);
it('run is not reentrant', /* duas run() ao mesmo tempo => uma só sequência de chamadas */);
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npx vitest run tests/unit/sync.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar `SyncEngine`.**

- [ ] **Step 4: Rodar e ver passar.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit** (`feat(sync): motor de sincronização com cursor, conflitos e espera crescente`).

---

### Task 10: Supabase, agendamento e indicador

**Files:**
- Create: `src/auth/client.ts`, `src/sync/supabase-remote.ts`, `src/sync/scheduler.ts`, `src/features/sync/status.ts`, `tests/unit/scheduler.test.ts`, `tests/remote/sync.test.ts`, `src/vite-env.d.ts` (tipos de `import.meta.env`)
- Modify: `src/app.ts` (indicador no topo), `src/i18n/*.json`, `.github/workflows/deploy.yml` (variáveis `VITE_*` a partir de *repository variables*)

**Interfaces:**
- Produces:
  - `supabase` (`src/auth/client.ts`): `createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })`.
  - `supabaseRemote(client: SupabaseClient): Remote`:
    - **`push`** = `from(table).upsert(rows sem _dirty e sem server_updated_at)`;
    - **`pull`** = `select('*')` com o filtro `.or(\`server_updated_at.gt.${at},and(server_updated_at.eq.${at},id.gt.${id})\`)` (ou nenhum, sem cursor), mais `.order('server_updated_at').order('id').limit(limit)`;
    - erro HTTP 401, ou sem sessão: lança `AuthError`.
  - `startScheduler(engine: SyncEngine, opts?: { debounceMs?: number }): { request(reason: 'open' | 'online' | 'visible' | 'write' | 'manual'): void; stop(): void }`:
    - `write` espera `debounceMs` (padrão 3000);
    - os outros motivos rodam na hora;
    - liga os eventos `online` e `visibilitychange`;
    - depois de um `error`, reprograma pela `nextRetryDelay()`.
  - `syncBadge(s: SyncStatus): string`: HTML do indicador (`<button data-a="sync" id="sync" class="sync">`). O texto vem de:
    - `sync.synced` ("Sincronizado");
    - `sync.pending` via `tp` ("1 pendente" / "N pendentes");
    - `sync.offline` ("Offline");
    - `sync.error` ("Falha ao sincronizar, tentando de novo");
    - `sync.auth` ("Entre de novo para sincronizar").

Uma regra CSS nova em `src/styles/app.css` (`.sync`) mostra o indicador pequeno, no canto do topo, com as cores atuais.

- [ ] **Step 1: Escrever os testes que falham**

```ts
// tests/unit/scheduler.test.ts (vi.useFakeTimers; engine falso que conta run())
it('debounces writes', /* 5 request('write') em 1 s => 1 run após 3 s */);
it('runs at once on open, online, visible and manual', /* 1 run por motivo */);
it('retries after an error with the engine delay', /* run devolve error, nextRetryDelay 2000 => nova run após 2 s */);
// tests/remote/sync.test.ts (pulado sem .env.test)
it('a real round trip between two devices', /* usuário de teste; aparelho 1 grava peso e série e roda sync; aparelho 2 (outro LocalDb) roda sync e tem as linhas */);
```

E em `tests/unit/ui.test.ts`: `it('badge texts in three languages', ...)` com `{state:'pending', pending:1}` dando "1 pendente", "1 pending" e "1 pendiente".

- [ ] **Step 2: Rodar e ver falhar.** Run: `npm test && npm run test:remote`. Expected: FAIL.

- [ ] **Step 3: Implementar.** No `deploy.yml`, o passo `npm run build` recebe `env:` com `VITE_SUPABASE_URL: ${{ vars.VITE_SUPABASE_URL }}`, `VITE_SUPABASE_ANON_KEY: ${{ vars.VITE_SUPABASE_ANON_KEY }}` e `VITE_TURNSTILE_SITE_KEY: ${{ vars.VITE_TURNSTILE_SITE_KEY }}`.

- [ ] **Step 4: Rodar e ver passar.** Run: `npm test && npm run test:remote`. Expected: PASS.

- [ ] **Step 5: Commit** (`feat(sync): Supabase, agendamento e indicador de sincronização`).

---

### Task 11: Conta: entrar, criar conta, recuperar senha e sair

**Files:**
- Create: `src/auth/session.ts`, `src/auth/screens.ts`, `src/auth/turnstile.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/auth.spec.ts`
- Modify: `src/main.ts`, `src/handlers.ts`, `src/features/plano/view.ts`, `src/i18n/*.json`, `tests/e2e/app.spec.ts`, `tests/e2e/offline.spec.ts`, `playwright.config.ts`
- Remove: `src/features/auth-local/lock.ts`, `tests/unit/lock.test.ts`

**Interfaces:**
- Consumes: `supabase`, `openLocalDb`, `loadStore`, `SyncEngine`, `startScheduler`.
- Produces (`src/auth/session.ts`):

```ts
export async function deviceUserId(db: LocalDb): Promise<string | null>;  // meta 'userId': "logado neste aparelho", sem depender da rede
export async function onSignedIn(db: LocalDb, userId: string): Promise<void>; // grava meta userId; se outro usuário estava no aparelho, limpa o banco local antes
export async function signOut(db: LocalDb, eraseDevice: boolean): Promise<void>; // supabase.auth.signOut() (ignora erro offline); apaga meta userId; se eraseDevice, db.clear()
```

- Produces (`src/auth/screens.ts`): `showAuth(mode: 'signin' | 'signup' | 'forgot' | 'reset', onDone: (userId: string) => void): void`. Desenha no mesmo `#login` da etapa 1, reaproveitando o CSS e o `LOGO`, com os ids:
  - `#af` (formulário), `#ae` (e-mail), `#ap` (senha), `#ap2` (repetir senha);
  - `#ac` (consentimento), `#ats` (captcha);
  - `#ax` ("Esqueci a senha"), `#an` ("Criar conta"), `#ai` ("Já tenho conta").

Regras:
- **Ao abrir** (`main.ts`):
  1. `initLocale()`, depois `openLocalDb()`.
  2. Se `deviceUserId()` existe: `loadStore`, a tela abre na hora e a sincronização começa em segundo plano, sem esperar rede nem sessão.
  3. Senão: `showAuth('signin')`. Sem rede, aparece `auth.needNetwork` ("Conecte-se à internet para entrar pela primeira vez.").
- **Criar conta:**
  - e-mail válido e senha com pelo menos 8 caracteres;
  - consentimento obrigatório (`auth.consent`: "Concordo que o Overload guarde meu peso e meus treinos para acompanhar minha evolução.");
  - captcha Turnstile, quando `VITE_TURNSTILE_SITE_KEY` existe;
  - `supabase.auth.signUp({ email, password, options: { captchaToken, emailRedirectTo: location.origin + '/overload/', data: { locale: getLocale(), consent_at: new Date().toISOString(), terms_version: '0' } } })`;
  - depois mostra `auth.checkEmail` ("Enviamos um link de confirmação para {email}.").
- **Entrar:** `signInWithPassword`, com mensagens traduzidas para credenciais erradas, e-mail não confirmado e falta de rede. Ao entrar:
  1. `onSignedIn`;
  2. uma primeira sincronização com o texto `auth.loading` ("Baixando seus treinos…");
  3. aplica `profiles.locale`, quando existe;
  4. abre o app.
- **Esqueci a senha:** `resetPasswordForEmail(email, { redirectTo: location.origin + '/overload/' })`. O link volta ao app com o evento `PASSWORD_RECOVERY` de `onAuthStateChange`, que abre `showAuth('reset')` e chama `updateUser({ password })`.
- **Sair:** fica no Plano (`data-a="logout"`) e abre um diálogo:
  - "Sair e manter os dados neste aparelho" ou "Sair e apagar os dados deste aparelho";
  - quando `pendingCount() > 0`, mostra antes o aviso `auth.pendingWarning` ("{n} alterações ainda não foram enviadas e serão perdidas se você apagar os dados.").
- **Trocar o idioma** no Plano também chama `setProfileLocale`.
- **Sessão vencida:**
  - o app continua abrindo pela `deviceUserId`;
  - o indicador mostra `sync.auth`, e tocar nele (com rede) abre `showAuth('signin')`;
  - entrar com **outro** usuário passa pela regra de `onSignedIn`.
- Os textos de erro do Supabase **nunca** aparecem crus: cada caso conhecido tem uma chave `auth.err.*`, e o resto mostra `auth.err.generic`.

`tests/e2e/fixtures.ts`: `seedDevice(page, opts?: { locale?: string })` abre `/overload/`, grava no IndexedDB `tests/fixtures/starter.json` e meta `userId = FIXTURE_USER`, e recarrega a página. A tela abre como num aparelho já logado e sem sessão: o indicador mostra `sync.auth`, e não há chamada de rede obrigatória.

- [ ] **Step 1: Escrever os testes que falham**

```ts
// tests/e2e/app.spec.ts: open(page) passa a chamar seedDevice(page); todos os testes da etapa 1 continuam,
// exceto os de bloqueio local (apagados). O teste de importação usa o backup antigo e espera '3 dias importados'.
// tests/e2e/auth.spec.ts
test('first open without an account shows sign in', /* sem seed: #af e #ae visíveis */);
test('opens offline with an expired session', /* seedDevice; context.setOffline(true); reload => aba Treino visível e indicador 'Offline' */);
test('sign up form validates consent and password', /* sem consentimento => erro; senha de 7 caracteres => erro; nenhuma chamada a /auth/v1/signup (page.route conta) */);
test('logout can keep or erase device data', /* seedDevice; Sair > apagar => volta para #af e o IndexedDB fica vazio */);
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npx playwright test`. Expected: FAIL.

- [ ] **Step 3: Implementar** a sessão, as telas e o Turnstile (script `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` carregado só na tela de cadastro). Apagar o bloqueio local, com as chaves `login.*` que só ele usava.

- [ ] **Step 4: Rodar e ver passar.** Run: `npm test && npx tsc --noEmit && npx playwright test`. Expected: PASS.

- [ ] **Step 5: Commit** (`feat(auth): contas com e-mail, confirmação, recuperação de senha e saída`).

---

### Task 12: Trazer os dados do aparelho no primeiro login

**Files:**
- Create: `src/features/sync/import-prompt.ts`, `tests/e2e/import.spec.ts`
- Modify: `src/features/treino/view.ts` (cartão no topo da aba Treino), `src/handlers.ts`, `src/i18n/*.json`

**Interfaces:**
- Consumes: `readLegacyStorage`, `legacyToRows`, `importRows`, meta `legacyImport`.
- Produces: `legacyPromptCard(): string`. Devolve vazio quando não há dados antigos, ou quando meta `legacyImport` já é `done` ou `dismissed`. O cartão mostra:
  - o texto `import.found` ("Encontramos {n} dias registrados neste aparelho antes da conta. Trazer para a sua conta?");
  - os botões `data-a="legacyimport"` e `data-a="legacyskip"`.

Regras:
- O cartão só aparece depois da primeira sincronização completa, porque os treinos da conta precisam estar no aparelho para o mapeamento.
- **Trazer:**
  1. `importRows(legacyToRows(...).rows)`;
  2. mostra `tp('plano.imported', n)` e o aviso de registros de fora, quando houver;
  3. grava meta `legacyImport = 'done'`;
  4. remove `localStorage['treino-auth']`.

  `treino-roxo` fica intacto, como cópia de segurança.
- **"Agora não":** grava `dismissed`. A importação pelo arquivo de backup continua possível no Plano.

- [ ] **Step 1: Escrever o teste que falha** (`tests/e2e/import.spec.ts`)

```ts
test('offers to bring legacy device data once', /* localStorage treino-roxo com 2 dias + seedDevice => cartão com '2 dias'; Trazer => toast '2 dias importados', cartão some, set de 07/12 visível; reload => cartão não volta */);
test('dismiss keeps the data untouched', /* Agora não => cartão some; localStorage treino-roxo intacto */);
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npx playwright test tests/e2e/import.spec.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar.**

- [ ] **Step 4: Rodar e ver passar.** Run: `npx playwright test`. Expected: PASS.

- [ ] **Step 5: Commit** (`feat: trazer os registros do aparelho para a conta`).

---

### Task 13: E-mails em três idiomas e configuração do Auth

**Files:**
- Create: `supabase/templates/confirm.html`, `supabase/templates/recovery.html`, `tests/unit/email-templates.test.ts`
- Modify: `supabase/config.toml`, `README.md`

**Interfaces:**
- Produces:
  - Dois modelos em Go template que escolhem o idioma por `{{ if eq .Data.locale "en" }}...{{ else if eq .Data.locale "es" }}...{{ else }}`, com pt-BR como padrão.
    - **confirm.html:** assunto e texto de "Confirme seu e-mail", com o link `{{ .ConfirmationURL }}`.
    - **recovery.html:** "Redefinir senha", com `{{ .ConfirmationURL }}`.
    - Visual simples, com as cores `#1d1745` e `#8f84ea` e sem imagens externas.
  - Em `supabase/config.toml`:
    - `[auth.email.template.confirmation]` e `[auth.email.template.recovery]` com `content_path`, e assunto neutro nos três idiomas (`"Overload: confirme seu e-mail · confirm your email · confirma tu correo"` e o equivalente para senha);
    - `site_url = "https://charleshgps.github.io/overload/"`;
    - `additional_redirect_urls` com `http://localhost:5173/overload/` e `http://localhost:4173/overload/`.

- [ ] **Step 1: Escrever o teste que falha** (`tests/unit/email-templates.test.ts`)

```ts
it('each template has the three languages and the link', /* para confirm.html e recovery.html: contém 'eq .Data.locale "en"', 'eq .Data.locale "es"', '{{ .ConfirmationURL }}' em cada ramo (3 ocorrências), e nenhum http:// externo além do link */);
it('config points to the templates and the site url', /* config.toml contém content_path das duas e site_url de produção */);
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npx vitest run tests/unit/email-templates.test.ts`. Expected: FAIL.

- [ ] **Step 3: Escrever os modelos e a configuração.**

- [ ] **Step 4: Rodar e ver passar.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Aplicar na produção (ação do Charles, com o painel aberto)**
  - `npx supabase link --project-ref <ref de produção>` e `npx supabase config push`. Se a versão da CLI não enviar os modelos, colar o HTML em Authentication → Email Templates.
  - **SMTP:** em Authentication → SMTP, usar o servidor do Resend (`smtp.resend.com`, porta 465, usuário `resend`, senha = chave de API) e remetente no domínio verificado. Sem domínio, adiar este passo e registrar no README que o limite do e-mail embutido vale até lá.
  - **Bot protection:** Turnstile com a *secret key*.
  - **URL Configuration:** conferir o *site URL* e as URLs de redirecionamento.
  - Teste manual: criar uma conta com `locale` en e uma com es e conferir o idioma dos e-mails recebidos.

- [ ] **Step 6: Commit** (`feat(auth): e-mails de confirmação e recuperação em três idiomas`).

---

### Task 14: Ponta a ponta com o servidor, publicação e documentação

**Files:**
- Create: `tests/e2e-remote/account.spec.ts`, `playwright.remote.config.ts`, `docs/superpowers/plans/stage2-checklist.md`
- Modify: `README.md`, `package.json` (`scripts.test:e2e:remote`)

**Interfaces:**
- Consumes: tudo das tarefas anteriores e o projeto de teste.

- [ ] **Step 1: Escrever o teste de ponta a ponta contra o projeto de teste** (pulado sem `.env.test`)

```ts
test('create account, train offline, sync, open on a second device', async ({ browser }) => {
  // e-mail único: overload-e2e+<timestamp>@example.com (projeto de teste sem confirmação e sem captcha)
  // aparelho 1: criar conta => 'Treino A' (o relógio fixo numa segunda); registrar peso 99.4; offline; registrar série 60×8; indicador '2 pendentes'
  // online => indicador 'Sincronizado'
  // aparelho 2 (novo contexto): entrar => mesma série 60×8 e peso 99,4
  // afterAll: apagar o usuário com a chave service role
});
```

- [ ] **Step 2: Rodar.** Run: `npm run test:e2e:remote`. Expected: PASS.

Se falhar, depurar com superpowers:systematic-debugging antes de mexer no teste.

- [ ] **Step 3: Lista de conferência manual (`docs/superpowers/plans/stage2-checklist.md`), feita no build local apontando para o projeto de teste e, por fim, no iPhone com a produção**
  - [ ] Criar conta, receber e-mail no idioma certo, confirmar e entrar
  - [ ] Esqueci a senha: e-mail, link volta ao app, nova senha funciona
  - [ ] Treinar offline, fechar o app, abrir de novo ainda offline, voltar a rede e ver "Sincronizado"
  - [ ] Segundo aparelho vê os dados; editar o mesmo dia nos dois e conferir que vale o mais recente
  - [ ] Trazer os dados do aparelho (conta nova num aparelho com registros da etapa 1)
  - [ ] Importar backup antigo e backup novo
  - [ ] Sair mantendo e sair apagando os dados
  - [ ] Os três idiomas nas telas novas (entrar, criar conta, indicador, diálogo de saída)
  - [ ] Abrir no iPhone instalado na tela de início (teste manual exigido pelo spec, seção 11)

- [ ] **Step 4: Publicação**
  - Em Settings → Secrets and variables → Actions → *Variables* do GitHub, criar `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e `VITE_TURNSTILE_SITE_KEY` da **produção**.
  - Aplicar as migrações na produção com `npm run db:push:prod`.
  - Abrir o PR da branch `stage2-account-sync` para a `main`.

- [ ] **Step 5: README**
  - variáveis de ambiente;
  - como aplicar migrações (teste e produção);
  - `npm run gen:catalog`;
  - `test:db`, `test:remote` e `test:e2e:remote`;
  - aviso de que a chave *service role* só existe em `.env.test` e nos *secrets*.

- [ ] **Step 6: Commit** (`docs: lista de conferência da etapa 2 e README`).

---

## Riscos desta etapa

- **Pausa do banco gratuito:** sem o backup semanal, que ficou de fora, o projeto de produção pausa após 1 semana sem nenhuma requisição. Enquanto houver uso diário isso não acontece. Se pausar, os aparelhos continuam funcionando offline, mas não sincronizam até alguém reativar o projeto no painel.
- **E-mail sem domínio:** sem domínio próprio, o cadastro de pessoas de fora depende do e-mail embutido do Supabase, que tem limite baixo de envios.
- **Ordem da publicação:** quem abrir o app novo precisa criar conta. Por isso as migrações e as variáveis da produção são configuradas antes do merge (Task 14, Step 4), e o cartão da Task 12 traz os registros antigos.
- **Formato antigo:** depois desta etapa, o app antigo não lê mais os dados novos. O `localStorage['treino-roxo']` é mantido intacto como cópia.
