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

## Publicação (nesta ordem, antes do merge)

1. Painel de produção configurado conforme o README, seção "Contas e e-mails" (modelos, SMTP, Turnstile, URLs).
2. `npx supabase link --project-ref <ref de produção>` e `npm run db:push:prod`.
3. Variáveis do repositório (Settings → Secrets and variables → Actions → Variables): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY`, todas da produção.
4. PR de `stage2-account-sync` para `main`. O deploy roda no merge.
