# Etapa 2: lista de conferência manual

Fazer primeiro no build local apontando para o projeto de **teste** (`.env.test`, `npm run test:e2e:remote` já cobre o caminho principal) e, por fim, no iPhone com a **produção**.

| Item | Teste | Produção (iPhone) |
|---|---|---|
| Criar conta, receber o e-mail no idioma certo, confirmar e entrar | [ ] | [ ] |
| Esqueci a senha: e-mail chega, o link volta ao app, a nova senha funciona | [ ] | [ ] |
| Treinar offline, fechar o app, abrir de novo ainda offline, voltar a rede e ver "Sincronizado" | [ ] | [ ] |
| Segundo aparelho vê os dados; editar o mesmo dia nos dois e conferir que vale o mais recente | [ ] | [ ] |
| Trazer os dados do aparelho (conta nova num aparelho com registros da etapa 1) | [ ] | [ ] |
| Importar backup antigo e backup novo | [ ] | [ ] |
| Sair mantendo e sair apagando os dados (com aviso de pendências quando houver) | [ ] | [ ] |
| Sessão vencida: o app abre, o indicador pede para entrar de novo e tocar nele abre a tela de entrar | [ ] | [ ] |
| Os três idiomas nas telas novas (entrar, criar conta, indicador, diálogo de saída, cartão de importação) | [ ] | [ ] |
| Abrir no iPhone instalado na tela de início (spec, seção 11) | — | [ ] |

## O que os testes automáticos já cobrem

- **Contra o projeto de teste** (`npm run test:remote`, `npm run test:e2e:remote`): isolamento entre usuários; ida e volta entre dois aparelhos; entrar, primeiro download, treino offline, "Offline", volta da rede, "Sincronizado" e segundo aparelho com a série e o peso.
- **Locais** (`npx playwright test`): primeira abertura sem conta e sem rede, validação do cadastro, erro de credenciais traduzido, sessão vencida, abrir offline, sair apagando os dados, cartão de dados antigos (trazer e "Agora não"), importação de backup antigo e os três idiomas sem texto em português sobrando.
- **Build de produção contra a produção** (feito em 11/12/2026): a tela de entrar abre e o Auth responde com a mensagem traduzida.

O que só dá para conferir à mão: e-mails chegando (idioma, link de confirmação e de nova senha), o iPhone instalado na tela de início e o conflito editando o mesmo dia em dois aparelhos de verdade.

## Estado da publicação (11/12/2026)

- [x] Projeto de teste `overload-test` (`ezkxokejwaoiesyazbye`) com as migrações; `.env.test` montado (sem `TEST_DB_URL`: redefina a senha do banco em Settings → Database para usar `db:push:test`).
- [x] Produção `overload` (`twqoejvwxpmxynzabwlm`) com as migrações, Site URL, confirmação de e-mail e senha mínima de 8.
- [x] Variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` no repositório.
- [ ] SMTP do Resend. Até lá, o e-mail embutido só entrega para membros da organização no Supabase (só o dono cria conta) e os modelos de e-mail não podem ser editados.
- [ ] Turnstile (opcional).
- [ ] Merge do PR.

As migrações foram aplicadas pelo SQL Editor do painel, com o registro em `supabase_migrations.schema_migrations`, então um `db push` futuro aplica só as migrações novas.

## Publicação (nesta ordem, antes do merge)

1. Painel de produção configurado conforme o README, seção "Contas e e-mails" (modelos, SMTP, Turnstile, URLs).
2. `npx supabase link --project-ref <ref de produção>` e `npm run db:push:prod`.
3. Variáveis do repositório (Settings → Secrets and variables → Actions → Variables): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY`, todas da produção.
4. PR de `stage2-account-sync` para `main`. O deploy roda no merge.
