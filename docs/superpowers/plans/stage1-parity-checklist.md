# Etapa 1: lista de paridade

Conferida em 2026-12-10 no build local (`npm run build && npm run preview`), a 390 px, com um roteiro do Playwright e comparação de capturas com o código legado (`docs/legacy/treino-roxo-src.html`).

- [x] Semana na faixa superior com o dia atual marcado
- [x] Peso da manhã: salvar e editar
- [x] Modos Completo, Curto e Academia cheia no treino de academia
- [x] Painel da série com − e +, valores sugeridos da última série
- [x] Marcar e desmarcar série; exercício concluído fecha e o próximo abre
- [x] Cronômetro de descanso no topo, +30 s e Pular, "Próxima série" no fim (o bipe não foi ouvido no teste automático; o código é o mesmo do legado)
- [x] Concluir treino mostra volume e recordes; Reabrir funciona
- [x] Evolução: média de 7 dias, gráfico do peso, cargas por exercício
- [x] Plano: tabelas de A, B, C, Casa 1 e Casa 2 e a progressão
- [x] Backup: exportar, importar (mesclando) e sair
- [x] Bloqueio por senha: criar, entrar, errar a senha (5 erros bloqueiam), esqueci a senha
- [x] Idioma: trocar entre pt-BR, en e es; nenhum texto em português fora do pt-BR nas três abas
- [x] Abre offline depois da primeira visita (`tests/e2e/offline.spec.ts`)
- [x] **Registros antigos:** backup no formato atual, com modos `"curto"` e `"cheia"`, importado; os dias aparecem e o modo é lido corretamente

Diferenças intencionais em relação ao app atual:
- Cartão de idioma no início do Plano.
- Cartão de backup sempre visível (o app é sempre o PWA local); sem o aviso "Modo local".
- O dia da semana por extenso vem do `Intl` ("Segunda-feira" em vez de "Segunda").
- A data do último backup passa a ser gravada como AAAA-MM-DD (dia local) e mostrada no formato do idioma; o valor antigo DD/MM/AAAA continua sendo lido.
- Registros novos gravam o modo em inglês (`"full"`, `"short"`, `"alt"`); o app antigo leria um backup novo sempre como treino completo.
- O descanso vem de segundos (`rest_s`) e aparece com `formatRest`: menos de 120 s como "90 s", senão em minutos ("2 min", "2,5 min" com o separador do idioma). Substitui o texto livre antigo ("2–3 min", "60–90 s").

Pendente (ação de pessoas): revisão dos textos `en.json` e `es.json` por alguém fluente, em especial os nomes dos exercícios.
