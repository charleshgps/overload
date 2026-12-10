# Overload: design do backend e do produto completo

Data: 2026-12-10. Autor: Charles, com Claude. Status: aguardando revisão.

## 1. Contexto e objetivo

O Overload é hoje um PWA de arquivo único (HTML com JavaScript), publicado no GitHub Pages, que guarda os dados só no aparelho (localStorage) e tem um bloqueio local por senha. O objetivo é transformá-lo em um **produto público** com contas reais, sincronização entre aparelhos, treinos editáveis pelo usuário e módulo de nutrição.

Restrições decididas:
- Público: produto aberto, com cadastro livre.
- Custo: **R$ 0 por mês** no começo (planos gratuitos).
- Distribuição: **PWA agora**, apps nas lojas depois (exige conta de desenvolvedor Apple e Google, que ainda não existe).
- Escopo: as quatro peças (conta e login, sincronização, editor de treinos, nutrição) ficam num único design, mas são **entregues em etapas**.

Fora de escopo deste design: pagamentos e assinatura, rede social, notificações push, apps nativos, login com Apple (entra com a versão para a App Store).

## 2. Decisão de servidor

Escolhido: **Supabase** (Postgres, Auth e API). Alternativas descartadas:
- Cloudflare Workers + D1: sem pausa por inatividade, mas login, sessões e recuperação de senha teriam que ser escritos e mantidos por nós, o que é o maior risco de segurança num produto público. Além disso, o plano gratuito do D1 falha as consultas quando estoura o limite diário.
- Firebase: sincronização offline nativa, mas banco NoSQL (ruim para histórico e relatórios de carga) e dependência do Google.

Limites do plano gratuito do Supabase conferidos em 2026-12-10 na página de preços: 50.000 usuários ativos por mês, 500 MB de banco por projeto, 5 GB de saída de dados, 1 GB de arquivos, e **pausa do projeto após 1 semana de inatividade**. O plano gratuito não inclui backups automáticos. Mitigação: rotina semanal no GitHub Actions (seção 10). Quando a capacidade encher, o próximo passo é o plano pago de US$ 25 por mês.

## 3. Arquitetura

- **Cliente:** PWA hospedado no GitHub Pages, *local-first*. Todo dado é lido e gravado primeiro no IndexedDB do aparelho; a sincronização com o servidor roda em segundo plano.
- **Servidor:** Supabase Auth (e-mail com senha e Google), Postgres na região de São Paulo e regras de acesso por linha (*row level security*). O app fala com o Supabase por HTTPS usando só a chave pública. A chave de administrador (*service role*) nunca vai para o app; ela só é usada em funções do servidor (exclusão de conta, exportação).
- **Sem servidor próprio** para manter: não há API escrita por nós na versão 1.

## 4. Modelo de dados

### Convenção de nomes
Tabelas e colunas em **inglês**, minúsculas, com sublinhado (`workout_exercises`, `updated_at`). O idioma do banco não depende do idioma do app: o texto que o usuário vê vem dos arquivos de tradução e das tabelas de tradução (seção 8). Sem aspas nos nomes, para as consultas funcionarem em qualquer caixa. A tabela interna de login do Supabase (`auth.users`) não pode ser renomeada; `profiles` é o perfil ligado a ela.

### Colunas comuns
Toda tabela de usuário tem: `id` (uuid, gerado no cliente), `user_id` (dono), `created_at`, `updated_at` (hora do cliente, usada para decidir conflitos), `server_updated_at` (hora do servidor, preenchida por gatilho e usada como cursor de sincronização) e `deleted_at` (exclusão lógica).

### Núcleo (etapas 2 e 3)
- `profiles`: `id` (igual ao id do login), `display_name`, `locale` (`pt-BR`, `en` ou `es`), `weight_unit` (`kg` ou `lb`), `consent_at`, `terms_version`.
- `exercises`: catálogo. `owner_id` nulo para exercícios do app (leitura para todos) ou preenchido para exercícios do próprio usuário. Colunas: `slug`, `name` (usado só nos exercícios do próprio usuário), `muscle_group`, `unit` (`kg` ou `s`).
- `workouts`: `name`, `focus`, `weekday` (0 a 6, opcional), `location` (`gym` ou `home`), `position`, `archived`, `template_code` (`A`, `B`, `C`, `H1`, `H2` ou nulo).
  - **`workouts.template_code`:** de qual treino inicial a linha veio. Liga o formato antigo na importação.
- `workout_exercises`: `workout_id`, `exercise_id`, `sets_count`, `rep_min`, `rep_max`, `rest_s`, `is_core` (entra no modo curto), `substitute_id`, `position`.
- `sessions`: `date`, `workout_id`, `mode` (`full`, `short` ou `alt`), `completed_at`.
- `set_logs`: `session_id`, `workout_exercise_id`, `exercise_id`, `set_number`, `kg`, `reps`, `done`. A carga é sempre guardada em kg; a conversão para `lb` é só de exibição.
  - **`set_logs.exercise_id`:** o exercício de fato feito. Ele é o substituto no modo `alt` e mantém o histórico por exercício entre treinos, como o app atual faz ("Supino reto" é o mesmo em A e C).
- `body_weights`: `date`, `kg`. Único por usuário e dia.

Os treinos atuais (A, B, C, Casa 1 e Casa 2) viram o **modelo inicial copiado para cada usuário novo**, que ele pode editar. O nome dos treinos copiados já sai no idioma do usuário.

### Nutrição (etapa 4)
`foods` (catálogo mais alimentos próprios), `recipes` e `recipe_items`, `nutrition_targets` (metas diárias), `meal_plans` e `meal_plan_items` (cardápio semanal) e `meal_logs` (o que foi comido). O detalhamento das colunas desta parte é feito num documento próprio antes da etapa 4, partindo do app de acompanhamento nutricional já existente.

### Tradução do catálogo
`exercise_translations` (`id`, `exercise_id`, `locale`, `name`, `instructions`) e, na etapa 4, `food_translations` (`food_id`, `locale`, `name`). Itens criados pelo usuário têm um único nome, no idioma em que ele escreveu, e não são traduzidos.
- **`exercise_translations.id`:** coluna uuid, para que todas as tabelas sincronizem pela mesma chave.

Os catálogos (`exercises`, `exercise_translations`) e `profiles` também têm `updated_at`, `server_updated_at` e `deleted_at`, para sincronizar pelo mesmo motor.

### Validação no banco
Restrições `CHECK` (por exemplo carga entre 0 e 1000 kg, repetições entre 0 e 1000, textos com tamanho máximo, valores permitidos para `locale`, `mode` e `location`), mais limites por usuário (número máximo de treinos, de exercícios próprios e de séries por dia) aplicados por gatilho, para impedir abuso e proteger os 500 MB.

## 5. Sincronização

- Cada alteração grava no IndexedDB e marca a linha como pendente. Uma fila envia os pendentes (upsert em lotes) e baixa as mudanças com `server_updated_at` maior que o último cursor guardado por tabela.
- Disparos: ao abrir o app, ao voltar a conexão, ao voltar para o app, alguns segundos após cada registro e por botão manual. Sem tempo real na versão 1.
- **Conflitos:** vale a edição mais recente por linha (`updated_at` do cliente). Apagar é só preencher `deleted_at` e segue a mesma regra. O peso da manhã tem uma linha por dia; se dois aparelhos gravarem o mesmo dia, vale o mais recente.
- **Offline e falhas:** o app inteiro e os dados funcionam sem rede; a fila sobrevive a fechar o app. Falhas têm nova tentativa com espera crescente, sem travar a tela. Um indicador mostra "Sincronizado", "N pendentes" ou "Offline".
- O primeiro login exige internet. Depois, o app abre offline mesmo com a sessão vencida e só pede novo login quando houver rede.
- **Primeiro uso com dados locais existentes:** o app pergunta se quer trazer os dados do aparelho para a conta e os envia na primeira sincronização. A importação do arquivo de backup atual também alimenta essa fila.
- Ao sair da conta, há a opção de apagar os dados do aparelho.

## 6. Contas e segurança

- Cadastro com e-mail e senha (confirmação por e-mail obrigatória) e login com Google. Recuperação de senha por e-mail.
- O e-mail embutido do Supabase tem limite baixo de envios e não serve para produção: será configurado um **SMTP próprio** com plano gratuito (candidato: Resend). Os limites atuais do plano gratuito do provedor escolhido devem ser conferidos antes da etapa 2.
- Captcha gratuito (Cloudflare Turnstile) no cadastro.
- Regras por linha em todas as tabelas de usuário: leitura e escrita só quando `user_id = auth.uid()`. Catálogo de exercícios e alimentos: leitura para todos os logados, escrita só do dono (linhas próprias) ou de administrador (linhas do app).
- Teste obrigatório de isolamento: dois usuários de teste tentando ler e alterar os dados um do outro precisam falhar.

## 7. Privacidade (LGPD)

- Peso e treino são dado de saúde: consentimento explícito e registrado no cadastro (`consent_at`, `terms_version`).
- Política de privacidade e termos de uso: o rascunho é preparado durante o projeto e **deve ser revisado por profissional jurídico antes do lançamento público**.
- Banco na região de São Paulo.
- O usuário pode **exportar todos os dados** (JSON) e **excluir a conta**; a exclusão roda numa função do servidor e remove de fato todas as linhas.

## 8. Idiomas (português do Brasil, inglês e espanhol)

- O app tem três idiomas na versão pública: **pt-BR**, **en** e **es**. O idioma inicial vem do navegador (`navigator.language`), com inglês como reserva; o usuário troca em Configurações e a escolha fica em `profiles.locale`.
- Todos os textos da interface ficam em arquivos de tradução por idioma (`src/i18n/pt-BR.json`, `en.json`, `es.json`) e nunca no código das telas. Isso já vale **a partir da etapa 1**, porque extrair textos depois é retrabalho em todas as telas.
- Datas, números e separador decimal (vírgula ou ponto) usam `Intl` do navegador. Peso em `kg` ou `lb`, escolhido no perfil; o banco sempre guarda kg.
- Catálogos (exercícios, e na etapa 4 alimentos) têm tabelas de tradução; itens criados pelo usuário não são traduzidos.
- E-mails de confirmação e de recuperação de senha, política de privacidade e termos também precisam existir nos três idiomas.

## 9. Estrutura do código

Projeto Vite + TypeScript no repositório `overload`, com publicação automática no GitHub Pages:

```
src/
  auth/            login, cadastro, sessão
  db/              IndexedDB local (esquema e acesso)
  sync/            fila, cursor, conflitos (sem conhecimento de treino)
  features/
    treino/        execução do treino, cronômetro, séries
    evolucao/      peso, gráficos, cargas
    editor/        criação e edição de treinos
    nutricao/      alimentos, receitas, metas, cardápio, registro
  i18n/            pt-BR.json, en.json, es.json
  ui/              identidade índigo, fonte Archivo, componentes
supabase/migrations/   banco versionado em SQL
.github/workflows/     publicação e backup semanal
docs/                  specs e planos
```

## 10. Backup e continuidade

Rotina semanal no GitHub Actions: faz uma consulta simples ao banco (evita a pausa por inatividade) e gera uma cópia (`pg_dump`) guardada em repositório **privado**. As credenciais ficam em *secrets* do GitHub, nunca no código.

## 11. Testes

- Unitários da lógica de sincronização e de conflitos, com servidor falso.
- Testes de isolamento entre usuários no banco real de testes.
- Ponta a ponta no navegador: criar conta, treinar offline, sincronizar, abrir em segundo aparelho.
- Teste manual no iPhone antes de cada entrega (o ambiente de desenvolvimento não tem iPhone).

## 12. Ordem de entrega

1. **Base:** projeto Vite + TypeScript com o app atual migrado, sem perder funções, já com todos os textos nos arquivos de tradução (pt-BR primeiro; en e es traduzidos nesta etapa).
2. **Conta e sincronização:** banco, regras de segurança, login, sync e importação do backup.
3. **Editor de treinos:** criar, editar, reordenar e arquivar treinos e exercícios.
4. **Nutrição:** alimentos, receitas, metas, cardápio e registro de refeições.
5. **Lançamento:** privacidade e termos, exportar e excluir conta, **beta fechado** com pessoas próximas e só depois abertura pública.

## 13. Riscos

- Escopo: a nutrição é quase um segundo app. Abrir ao público sem as etapas 1 a 3 sólidas é desaconselhado; por isso o beta fechado.
- O limite de e-mail gratuito e a pausa do banco são contornáveis, mas exigem atenção contínua.
- Capacidade (estimativa, não medida): cerca de 150 bytes por série com índices e cerca de 2 MB por usuário ativo por ano só de treino; o plano gratuito comporta algumas centenas de usuários ativos, e a nutrição consome mais. O sinal para migrar ao plano pago é chegar perto de 400 MB.
- Comportamentos de iOS (armazenamento, instalação, notificações) só podem ser confirmados num iPhone real.
- Aviso jurídico: o rascunho de privacidade e termos não substitui revisão profissional. Com usuários fora do Brasil, outras leis de proteção de dados podem se aplicar além da LGPD (por exemplo a europeia, se houver usuários na Europa); isso precisa ser avaliado por profissional jurídico antes de divulgar fora do país.
- Tradução: manter três idiomas triplica o texto a revisar em cada mudança. Alimentos variam por país (a tabela TACO que você usa é brasileira), então o catálogo de nutrição em inglês e espanhol exigirá outra fonte de dados nutricionais.

## 14. Decisões necessárias antes de cada etapa

- Antes da etapa 2: escolher o provedor de SMTP; criar o projeto Supabase na região de São Paulo (conta do Charles); configurar o login com Google (projeto no Google Cloud).
- Antes da etapa 4: documento de dados da nutrição, partindo do app de acompanhamento atual.
- Antes da etapa 2: confirmar como enviar os e-mails de confirmação e recuperação de senha em três idiomas (o modelo de e-mail do Supabase e o provedor de SMTP escolhido precisam permitir isso).
- Antes do lançamento: revisão jurídica dos termos; decidir o nome definitivo de domínio, caso se queira sair do endereço do GitHub Pages.
