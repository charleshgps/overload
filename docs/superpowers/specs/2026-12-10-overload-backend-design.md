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

Limites do plano gratuito do Supabase conferidos em 2026-12-10 na página de preços: 50.000 usuários ativos por mês, 500 MB de banco por projeto, 5 GB de saída de dados, 1 GB de arquivos, e **pausa do projeto após 1 semana de inatividade**. O plano gratuito não inclui backups automáticos. Mitigação: rotina semanal no GitHub Actions (seção 9). Quando a capacidade encher, o próximo passo é o plano pago de US$ 25 por mês.

## 3. Arquitetura

- **Cliente:** PWA hospedado no GitHub Pages, *local-first*. Todo dado é lido e gravado primeiro no IndexedDB do aparelho; a sincronização com o servidor roda em segundo plano.
- **Servidor:** Supabase Auth (e-mail com senha e Google), Postgres na região de São Paulo e regras de acesso por linha (*row level security*). O app fala com o Supabase por HTTPS usando só a chave pública. A chave de administrador (*service role*) nunca vai para o app; ela só é usada em funções do servidor (exclusão de conta, exportação).
- **Sem servidor próprio** para manter: não há API escrita por nós na versão 1.

## 4. Modelo de dados

### Convenção de nomes
Tabelas e colunas em português, em minúsculas, sem acento, com sublinhado entre palavras (`treino_exercicios`, `atualizado_em`). Nos textos e nas telas aparecem como Usuarios, Treinos etc., mas no Postgres ficam em minúsculas **sem aspas**: nomes escritos com maiúsculas entre aspas obrigariam a repetir as aspas em toda consulta, enquanto sem aspas o banco ignora a diferença de caixa e `SELECT * FROM Treinos` funciona igual. A tabela interna de login do Supabase (`auth.users`) não pode ser renomeada; a tabela `usuarios` é o perfil ligado a ela.

### Colunas comuns
Toda tabela de usuário tem: `id` (uuid, gerado no cliente), `usuario_id` (dono), `criado_em`, `atualizado_em` (hora do cliente, usada para decidir conflitos), `atualizado_servidor_em` (hora do servidor, preenchida por gatilho e usada como cursor de sincronização) e `excluido_em` (exclusão lógica).

### Núcleo (etapas 2 e 3)
- `usuarios`: `id` (igual ao id do login), `nome`, `unidade_peso`, `consentimento_em`, `versao_termos`.
- `exercicios`: catálogo. `dono_id` nulo para exercícios do app (leitura para todos) ou preenchido para exercícios do próprio usuário. Colunas: `nome`, `grupo_muscular`, `unidade` (kg ou s), `instrucoes`.
- `treinos`: `nome`, `foco`, `dia_semana` (0 a 6, opcional), `local` (academia ou casa), `ordem`, `arquivado`.
- `treino_exercicios`: `treino_id`, `exercicio_id`, `qtd_series`, `rep_min`, `rep_max`, `descanso_s`, `essencial` (entra no modo curto), `substituto_id`, `ordem`.
- `sessoes`: `data`, `treino_id`, `modo` (completo, curto, cheia), `concluida_em`.
- `series_registradas`: `sessao_id`, `treino_exercicio_id`, `numero`, `kg`, `reps`, `feita`.
- `pesos_corporais`: `data`, `kg`. Único por usuário e dia.

Os treinos atuais (A, B, C, Casa 1 e Casa 2) viram o **modelo inicial copiado para cada usuário novo**, que ele pode editar.

### Nutrição (etapa 4)
`alimentos` (catálogo mais alimentos próprios), `receitas` e `receita_itens`, `metas_nutricionais` (metas diárias), `cardapios` e `cardapio_itens` (cardápio semanal) e `refeicoes_registradas` (o que foi comido). O detalhamento das colunas desta parte é feito num documento próprio antes da etapa 4, partindo do app de acompanhamento nutricional já existente.

### Validação no banco
Restrições `CHECK` (por exemplo carga entre 0 e 1000 kg, repetições entre 0 e 1000, textos com tamanho máximo), mais limites por usuário (número máximo de treinos, de exercícios próprios e de séries por dia) aplicados por gatilho, para impedir abuso e proteger os 500 MB.

## 5. Sincronização

- Cada alteração grava no IndexedDB e marca a linha como pendente. Uma fila envia os pendentes (upsert em lotes) e baixa as mudanças com `atualizado_servidor_em` maior que o último cursor guardado por tabela.
- Disparos: ao abrir o app, ao voltar a conexão, ao voltar para o app, alguns segundos após cada registro e por botão manual. Sem tempo real na versão 1.
- **Conflitos:** vale a edição mais recente por linha (`atualizado_em` do cliente). Apagar é só preencher `excluido_em` e segue a mesma regra. O peso da manhã tem uma linha por dia; se dois aparelhos gravarem o mesmo dia, vale o mais recente.
- **Offline e falhas:** o app inteiro e os dados funcionam sem rede; a fila sobrevive a fechar o app. Falhas têm nova tentativa com espera crescente, sem travar a tela. Um indicador mostra "Sincronizado", "N pendentes" ou "Offline".
- O primeiro login exige internet. Depois, o app abre offline mesmo com a sessão vencida e só pede novo login quando houver rede.
- **Primeiro uso com dados locais existentes:** o app pergunta se quer trazer os dados do aparelho para a conta e os envia na primeira sincronização. A importação do arquivo de backup atual também alimenta essa fila.
- Ao sair da conta, há a opção de apagar os dados do aparelho.

## 6. Contas e segurança

- Cadastro com e-mail e senha (confirmação por e-mail obrigatória) e login com Google. Recuperação de senha por e-mail.
- O e-mail embutido do Supabase tem limite baixo de envios e não serve para produção: será configurado um **SMTP próprio** com plano gratuito (candidato: Resend). Os limites atuais do plano gratuito do provedor escolhido devem ser conferidos antes da etapa 2.
- Captcha gratuito (Cloudflare Turnstile) no cadastro.
- Regras por linha em todas as tabelas de usuário: leitura e escrita só quando `usuario_id = auth.uid()`. Catálogo de exercícios e alimentos: leitura para todos os logados, escrita só do dono (linhas próprias) ou de administrador (linhas do app).
- Teste obrigatório de isolamento: dois usuários de teste tentando ler e alterar os dados um do outro precisam falhar.

## 7. Privacidade (LGPD)

- Peso e treino são dado de saúde: consentimento explícito e registrado no cadastro (`consentimento_em`, `versao_termos`).
- Política de privacidade e termos de uso: o rascunho é preparado durante o projeto e **deve ser revisado por profissional jurídico antes do lançamento público**.
- Banco na região de São Paulo.
- O usuário pode **exportar todos os dados** (JSON) e **excluir a conta**; a exclusão roda numa função do servidor e remove de fato todas as linhas.

## 8. Estrutura do código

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
  ui/              identidade índigo, fonte Archivo, componentes
supabase/migrations/   banco versionado em SQL
.github/workflows/     publicação e backup semanal
docs/                  specs e planos
```

## 9. Backup e continuidade

Rotina semanal no GitHub Actions: faz uma consulta simples ao banco (evita a pausa por inatividade) e gera uma cópia (`pg_dump`) guardada em repositório **privado**. As credenciais ficam em *secrets* do GitHub, nunca no código.

## 10. Testes

- Unitários da lógica de sincronização e de conflitos, com servidor falso.
- Testes de isolamento entre usuários no banco real de testes.
- Ponta a ponta no navegador: criar conta, treinar offline, sincronizar, abrir em segundo aparelho.
- Teste manual no iPhone antes de cada entrega (o ambiente de desenvolvimento não tem iPhone).

## 11. Ordem de entrega

1. **Base:** projeto Vite + TypeScript com o app atual migrado, sem perder funções.
2. **Conta e sincronização:** banco, regras de segurança, login, sync e importação do backup.
3. **Editor de treinos:** criar, editar, reordenar e arquivar treinos e exercícios.
4. **Nutrição:** alimentos, receitas, metas, cardápio e registro de refeições.
5. **Lançamento:** privacidade e termos, exportar e excluir conta, **beta fechado** com pessoas próximas e só depois abertura pública.

## 12. Riscos

- Escopo: a nutrição é quase um segundo app. Abrir ao público sem as etapas 1 a 3 sólidas é desaconselhado; por isso o beta fechado.
- O limite de e-mail gratuito e a pausa do banco são contornáveis, mas exigem atenção contínua.
- Capacidade (estimativa, não medida): cerca de 150 bytes por série com índices e cerca de 2 MB por usuário ativo por ano só de treino; o plano gratuito comporta algumas centenas de usuários ativos, e a nutrição consome mais. O sinal para migrar ao plano pago é chegar perto de 400 MB.
- Comportamentos de iOS (armazenamento, instalação, notificações) só podem ser confirmados num iPhone real.
- Aviso jurídico: o rascunho de privacidade e termos não substitui revisão profissional.

## 13. Decisões necessárias antes de cada etapa

- Antes da etapa 2: escolher o provedor de SMTP; criar o projeto Supabase na região de São Paulo (conta do Charles); configurar o login com Google (projeto no Google Cloud).
- Antes da etapa 4: documento de dados da nutrição, partindo do app de acompanhamento atual.
- Antes do lançamento: revisão jurídica dos termos; decidir o nome definitivo de domínio, caso se queira sair do endereço do GitHub Pages.
