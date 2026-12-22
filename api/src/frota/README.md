# Frota do SAMU+ e retenção de maca

Aba **Frota** do painel (`?tab=frota`) e o aviso "viatura há 40 min ou mais
em hospital", que aparece em qualquer aba.

## De onde vem

| Fonte | O quê | Frequência |
|---|---|---|
| `GET {SAMUMAIS_API_URL}/localizacoes/ultimas-posicoes` (Bearer `SAMUMAIS_TOKEN`) | última posição de cada **equipe** | 2 min (rastro: 30 s) |
| `status-unidades.php` (pública, sem token) | vínculo unidade↔equipe, bateria, sinal, velocidade | 10 min, ou antes se aparecer equipe nova |

A API não diz qual viatura é cada equipe (`id_equipe` ≠ id da unidade). O
vínculo sai da página de status; se ela sair do ar, vale o último salvo em
`frota_estado`. A pedir à IMTECH: incluir `id_unidade` na API.

## Regras (`regras.ts`, testadas em `regras.test.ts`)

- **Numeral acima de 74 = dado lixo** (RMS, nunca teve conexão com o SAMU+):
  fora do catálogo, do painel, da linha do tempo e dos avisos; vale também
  para o nome no SAMU+ ("MT 76 (SF)"). LFEX não existe: mesmo lixo, e "LFEX 01"
  não toma a SM01 pelo número (`catalogo.ts`, `NUMERO_MAX`).
- **Nome no SAMU+ → código do catálogo:** primeiro o código exato
  (`CB 02 (A)` → CB02); depois, para quem sobrou, o número (`PB 60 [A]` →
  BR60, viatura remanejada). Motos (`MT`) e unidades de evento (`FV 02`) ficam
  fora do catálogo.
- **Chegada:** a até 150 m de um ponto do local — o pino do prédio ou um
  estacionamento aprendido. Pontos que se cruzam: vence o mais perto. Moto e
  desativada não entram na conta.
- **Trava:** a parada fica presa ao local onde chegou; nunca passa para o
  vizinho (HGESF, 16º Centro e Mário Leal estão a 90–180 m um do outro). Segue
  enquanto a viatura estiver a até 200 m de um ponto do local, ou a até 150 m
  de onde parou na chegada (2+ posições a até 50 m) — o GPS oscila.
  **Chegada** (20 min): também segue a viatura até 300 m do local, a até
  150 m da última posição; pulo para longe espera a próxima posição (parou
  ali, segue; continuou, fecha na hora do pulo). Depois da chegada, sair para
  longe fecha na hora: lanchonete ou ocorrência perto, depois de liberar, não
  vira retenção (`seguir`).
- **Estacionamento aprendido** (`aprenderPontos`, a cada 30 min, paradas de
  10+ min dos últimos 30 dias fora da base): cada parada grava onde o GPS
  ficou parado mais tempo entre as paradas que começaram na chegada
  (`estavel_lat/lng/n`). 3 viaturas diferentes em 2
  dias no mesmo lugar (40 m), a 60–300 m do pino, viram ponto do local. O
  mesmo lugar aprendido por dois locais fica com quem tem mais viaturas;
  em cima do pino de outro local, nunca. Aparece como círculo no mapa.
- **Na UPA:** mesma regra e mesmo alerta (painel e Telegram aos 40 min), nas
  20 UPAs de `upas.ts`. No mapa o nome da UPA só aparece com viatura dentro;
  na linha do tempo, só a UPA que teve parada. UPA não cruza com o
  Acolhimentos (nunca "sem notificação").
- **Base no hospital ou na UPA:** a base do Pau Miúdo fica entre o HGESF e o
  Mário Leal; a de Cajazeiras, a 60 m do Municipal; San Martin, Periperi,
  Santo Antônio, São Cristóvão e Rodrigo Argolo dentro da UPA. Valéria e
  12º Centro: ponto da UPA de mesmo nome, por suposição (ver `catalogo.ts`).
  Parada a até 150 m da **própria base**
  é registrada com `na_base = true`: aparece em cinza na tabela e na linha do
  tempo, com hora de entrada, mas sem alerta nem Telegram. Base ↔ hospital
  troca de parada com a mesma histerese (150 m entra, 200 m sai).
- **Alerta:** 40 min **e viatura em ocorrência** no mapa de equipes
  (`ocorrencias.ts`). Livre no mapa (sem ocorrência aberta) não alerta:
  parada sem paciente não é retenção — painel mostra "livre · sem aviso" e
  ela fica fora de cobrança, balanço e adesão. Não depende de a equipe apertar
  "chegada": ganhou ocorrência ainda parada, alerta na hora. Mapa mudo ou
  viatura fora dele: alerta como sempre. Sem posição nova há 15 min o relógio
  congela; sem posição há 1 h a parada fecha como `sem-sinal`.
- **Mário Leal fora da frota** (20/10/2026): fica a 120 m do pátio da base do
  Pau Miúdo; a BR60 parou 46 min no pátio, livre, e virou aviso "no Mário
  Leal". Paradas antigas dele saem da linha do tempo e do histórico.
- **Pátio comum** (`PATIOS_COMUNS` em `catalogo.ts`): os dois pátios da base
  do Pau Miúdo (medidos no GPS) valem como base para viatura de **qualquer**
  base — entra a 40 m, sai a 90 m. Sem isso, viatura de fora parada ali caía
  no 16º Centro Imbassahy (PA Maria Conceição) — 274 paradas em 30 dias. A
  vaga do PA (24 m do pino) e a porta do HGESF ficam fora. "Base ocupada"
  continua só para a própria base.
- **Aristides Maltez** e **Cardio Pulmonar / Jorge Valente** (privados,
  prédios colados — um local só; desde 30/10/2026):
  hospitais fora do painel, só na frota (chegada vira parada, alerta de 40 min,
  linha do tempo, histórico e balanço). Fora do Acolhimentos
  (`NO_ACOLHIMENTOS`): nunca "sem notificação". Antes de entrar, parada lá não
  ficava registrada em lugar nenhum — o coletor só passou a guardar trilha em
  22/11/2026 (`frota_posicoes`) e a API do SAMU+ nega `/localizacoes` (403) ao
  nosso token.
- **Situação de cada viatura:** `mapa` (posição da última hora) ·
  `sem-sinal` · `fora-do-turno` (SD entre 19h e 7h; as de 08h–20h rodam as
  24 h) · `desativada` (lista `DESATIVADAS_ATE_SEGUNDA_ORDEM` ou
  informada no painel, até a virada). Ficar sem sinal não desativa ninguém:
  vira `sem-sinal` e aviso no grupo; a providência é manual.

## Diagnóstico e vigia

`GET /tabela/api/frota/diagnostico` (serviço: `http://127.0.0.1:3001/...`):
idade da última coleta, erros recentes (coleta, vínculos, aviso Telegram,
aprendizado — repetidos viram uma linha com contagem), paradas abertas e à
espera de pulo, e o aprendizado (pontos ativos e histórico de
aprendeu/esqueceu). Fica em `frota_estado` (`erros`, `aprendizado`): o log
do container some a cada deploy, isto não.

## Linha do tempo e avisos no grupo da frota

- `GET /tabela/api/frota/linha-do-tempo?horas=N` (1–72): paradas que tocam a
  janela; as abertas sempre entram.
- Todos os avisos vão ao **grupo da frota** (`TELEGRAM_FROTA_CHAT_ID`; vazio
  = nada sai, só o registro). Desde 29/09/2026 as paradas saíram do
  REGULADORES - RECADOS; aviso aberto de antes fecha lá (`aviso_chat` nulo).
  `FROTA_AVISOS_TELEGRAM=0` desliga tudo. chat_id de grupo novo: o admin
  manda `/id@ReguladorSAMU_bot` lá.
- **Parada de 40 min:** uma mensagem por parada, editada a cada coleta
  (`aviso.ts`; `aviso_msg_id`/`aviso_chat`). Na saída, a mensagem é editada e
  **respondida** ("saiu às…") — edição não notifica ninguém, resposta sim.
  A edição termina com "aviso das 14:18, atualizado às 14:34": o Telegram
  mostra no balão a hora do envio e não marca edição de bot.

## Histórico em agregados (`historico.ts`, testado em `historico.test.ts`)

`GET /tabela/api/frota/historico?dias=N` (1–60, padrão 14; dias de Salvador,
o de hoje incluído). Quem lê é o **dash da gestão** (repo `dash`), pela porta
local. Só contagem e minuto — nada de paciente, protocolo, endereço ou médico.

- `retencao`: por dia e local, paradas de 10 min ou mais fora da própria base
  (`visitas`), as de 40 min ou mais (`retidas`), minutos somados e o que
  passou de 40 (`excedenteMin`). `faixas`: as mesmas por faixa de 3 h.
- `uso`: por dia e viatura do catálogo, ocorrências e minutos em ocorrência
  (mapa de equipes, sobreposição não conta em dobro), minutos em porta, em
  parada de 40+ e fora de operação. `mapa`: horas do dia com dado do mapa de
  equipes — dia com poucas horas não serve de base para "uso".
- `fora`: minutos fora de operação por dia e motivo. `destino`: mediana e P90
  do "chegada ao hospital" até a liberação.
- `viaturas`: o catálogo sem as desativadas até segunda ordem (o denominador).
- **Porta declarada** (`PORTAS` em `hospitais.ts`): a UPA Cabula aprendeu a
  baia da emergência do HGRS como estacionamento dela (72 paradas na UPA contra
  4 no hospital em 12 dias), e quem entra no HGESF pela praça trava no 16º
  Centro. O histórico conta no hospital a parada cujo GPS ficou a até 40 m da
  porta dele, sem reescrever o banco. Desde 13/10/2026 a parada ao vivo também
  respeita a porta (chegada a até 40 m dela abre no dono) e um local não aprende
  como estacionamento a porta declarada de outro. A porta conta como o pino (150 m
  em volta dela, vence o ponto mais perto) e a parada que abriu no vizinho ao
  passar muda de dono quando a viatura estaciona mais perto de um local com
  porta. A UPA Cabula tem `raio` próprio de 50 m
  (`upas.ts`) e não aprende estacionamento: na dúvida, é HGRS. O passado foi regravado por `scripts/corrigir-cabula-hgrs.sh`.
- **Não tem quilômetro rodado**: o rastro (`frota_posicoes`) só existe desde
  22/11/2026 e só por 5 dias (`RASTRO_DIAS`, `detalhe.ts`).

## Detalhe da viatura e "saiu da cerca" (`detalhe.ts`, testado em `detalhe.test.ts`)

Clicar na viatura (botão no balão do mapa, linha da tabela de hospitais, caixa
"Saíram do hospital…" ou um aviso) abre o modal `DetalheViatura.tsx`:
ocorrência, parada, rastro do GPS e uma linha do tempo que junta os status da
equipe (mapa de equipes) com o que o GPS viu (entrou/saiu da cerca, 40 min,
sem sinal). `GET /tabela/api/frota/viaturas/:chave` (a Central alcança: o
porteiro libera `/tabela/api/frota/*`).

- **Rastro:** `frota_posicoes` (chave, em, lat, lng), lido a cada 30 s
  (`coletarRastro`, separado do ciclo de 2 min: o tablet manda a cada ~60 s),
  5 dias (`RASTRO_DIAS`; limpa junto do aprendizado, a cada 30 min).
- **Janela do modal** (`janelaDoRastro`): em ocorrência, desde a vinculação
  da viatura a ela (o primeiro status dela nesta ocorrência); fora de
  ocorrência, a última hora. Seletor do modal: em "ocorrência" (o padrão) o
  slider é um cursor ponto a ponto, com a hora exata de cada posição marcada
  no mapa (só no navegador, sem chamar a API); numa escala, como o timeframe
  de um gráfico de bolsa — 5 min (até 2 h), 15 min (até 6 h), 1 h (até 24 h)
  ou 4 h (até 5 dias) — o slider dá os últimos N minutos (`?minutos=N`;
  `?horas=N` ainda vale), que podem ser menos que o padrão. O seletor estreita
  o rastro; a linha do tempo cobre sempre ao menos o padrão. O protocolo tem 4 dígitos e recomeça todo dia, e `frota_ocorrencias`
  é única por (chave, protocolo): status de antes da abertura é de outra
  ocorrência e não conta para a vinculação. Acolhimentos só cruza as paradas
  das últimas 24 h, por mais que o seletor volte.
  Mapa no Google Maps (`MapaRastroGoogle.tsx`, a chave e o `mapId` da aba
  Frota via `/encaminhamento/config`, Mapa | Satélite, hora do ponto ao passar
  o mouse); sem chave ou se o Google falhar, Leaflet + OSM (`MapaRastro.tsx`).
- **Fases pelo GPS** (`fases.ts`, testado em `fases.test.ts`): o que a viatura
  fez, não o que a equipe apertou (em nov/2026 a equipe registrou "saída da
  base" em 0% das ocorrências, "chegada ao local" em 40%, "saída do local" em
  2%). Partida: estava a 150 m da própria base (`COORDENADAS_BASES` ou parada
  de base) e passou de 200 m; fora da base, quando andou 80 m. Local: parada
  de 5+ min a até 80 m, fora de cerca e da base, entre a partida e a unidade
  (paradas a até 150 m uma da outra se juntam); qual delas é o local: a que
  contém a "chegada ao local" apertada, senão a primeira de 10+ min. As outras
  viram paradas intermediárias ("procurando o endereço?" se antes do local e a
  até 1 km dele). Unidade: a primeira cerca de hospital/UPA com 3+ min (passar
  pela cerca dá ~2 min) ou a do botão "chegada ao hospital"; sem
  parada de rua e com outra unidade depois, a primeira foi o local
  (transferência). Base dentro de hospital/UPA (Periperi na UPA Adroaldo
  Albergaria): a parada de base é a unidade quando o "chegada ao hospital" cai
  nela; o detalhe mostra a UPA ("onde fica a base") e, com a ocorrência ainda
  vinculada, um aviso para confirmar se levou o paciente ou encerrou (cita o
  "Disponível" apertado antes, quando houver). Retorno: até voltar à base.
  No mapa: marcos com hora (saída da base, chegada/saída da unidade, volta à
  base) e, enquanto vinculada, a viatura com brilho verde neon e a caixa do
  rastro em verde, com a faixa "Vinculada à ocorrência N · status …". O detalhe traz `fases` (marcos,
  `tempos` saída/resposta/no local/transporte/na unidade/retorno, o que a
  equipe registrou) e a `fase` de cada ponto do rastro; o modal pinta o rastro
  por fase e mostra os tempos. Sem o ponto da ocorrência (a ponte do mapa só
  manda endereço e bairro) tudo é estimativa: a linha do tempo diz "pelo GPS".
  Validado no rastro real de 23/11 (158 ocorrências): GPS e botão de chegada
  com mediana de +5 min (a equipe aperta depois).
- **Protocolo repetido:** 4 dígitos, recomeça todo dia; `frota_ocorrencias` é
  única por (chave, protocolo). O mesmo número sumido há 6 h ou com outra
  abertura arquiva a linha antiga (`protocolo@AAAAMMDD-id`, com os status
  dela) e a de agora nasce limpa. O aviso de base ocupada vale por 12 h, não
  pelo número para sempre.
- **Fora da cerca** (`foraDaCerca`): o mapa de equipes segue em "CHEGADA AO
  HOSPITAL", mas a última parada fora da base fechou por saída depois do status
  (folga de 10 min) e a viatura não está em outro hospital/UPA. Provável
  liberação sem registro. `ViaturaFrota.foraDaCerca` traz a hora da saída; o
  painel mostra a caixa na hora e o aviso em qualquer aba a partir de
  `FORA_CERCA_MIN` (15 min). Em 14 dias até 22/11/2026: ~7 casos/dia com 15+ min,
  19 com 2 h+.
- **Aviso no grupo da frota** (desde 22/11/2026, autorizado pelo dono): aos
  15 min fora, uma mensagem por parada (`frota_alertas` tipo `fora-cerca`,
  `textoForaDaCerca`); respondida quando resolve (`fimForaDaCerca`: status
  novo, liberada no mapa, voltou a um hospital). Sem sinal ou desativada:
  fecha sem resposta; mapa de equipes mudo: segue aberto. Viatura nessa
  situação não gera também o "base ocupada".
- **Chegada registrada sem GPS no hospital** (10+ min, nenhuma parada perto da
  hora): aviso âmbar no modal — destino fora da lista ou posição errada.
- A última saída por viatura fica em memória (`ultimasSaidas`), recarregada no
  boot das paradas das últimas 12 h.
- **Também no modal:** a notificação do Acolhimentos da parada (chegada,
  maca retida/devolvida, passagem, liberação e motivos na linha do tempo; "sem
  notificação" com o critério da cobrança — só USA em hospital), o MR de cada
  status (`frota_ocorrencia_status.medico`) e a equipe do turno (aba Equipe,
  `equipeDe`). A equipe inteira depende de `ESCALA_TOKEN` no `.env` (=
  `ESPERADOS_TOKEN` do escalas-e-trocas); sem ele, só o médico com chegada na
  Mesa do Plantões. Configurado no LIVE em 22/11/2026 (antes disso a USB
  ficava sem responsável).

## Análise de retenção (`retencao.ts`, tela `/tabela/retencao`)

`GET /tabela/api/frota/retencao?de=AAAA-MM-DD&ate=AAAA-MM-DD` (dias de
Salvador, `ate` incluído, até 184 dias; padrão 30): cada parada de 10+ min fora
da base, compacta (`[entrada em min, minutos, local, viatura, situação, fim]`),
com o perfil do local (`geral`/`psiq`/`infecto` do painel, `privado` só na
frota, `upa`). Mesma regra do histórico (porta declarada puxa para o dono). A
tela (`web/src/components/frota/retencao/`) filtra e agrega no navegador:
mediana, P90, % com 40+ min, horas além do limite, tendência, distribuição,
dia × hora, comparação por local/perfil/viatura/base e CSV. Paradas livres
(sem ocorrência no mapa) ficam fora por padrão.

**Só chefia e admin**: o porteiro (`mnrs-portal`, `retencaoBarra`) responde
403 a `/tabela/api/frota/retencao*` sem papel `chief`/`admin` — inclusive à
Central. `/retencao/acesso` é a sonda do atalho na aba Frota.

 (`sinal.ts`, testado em `sinal.test.ts`)

Só entra viatura do catálogo, escalada agora e não desativada. Só caso
**agudo** vai ao grupo na hora; muda há 3 h+ é crônica e fica só numa linha
do resumo e do `/frota` (com 12 h, as mudas desde a troca das 07h ocupavam o
topo do ranking).

- **Queda de sinal:** 10 min sem posição (chegam a cada 2 min). Só abre se
  vista antes de 30 min de silêncio — deploy ou viatura muda desde cedo não
  dispara. Uma mensagem, editada a cada coleta com o que o SAMU+ registrou
  do app (**sem internet** = caiu com conexão `none`; bateria abaixo de 20%);
  na volta, editada e respondida ("voltou às…"). Fecha sem resposta ao sair
  do turno ou aos 3 h.
- **Reincidência:** queda até 60 min depois da volta da anterior não avisa,
  a não ser que dure 30 min.
- **Sinal instável:** 3 quedas em 3 h (a atual conta) — uma mensagem, no
  máximo a cada 6 h por viatura.
- **Surto:** 8 quedas no mesmo ciclo = o SAMU+ parou, não as viaturas. Uma
  mensagem só; as quedas ficam silenciadas.
- **Bateria:** abaixo de 20%, lida há até 30 min, transmitindo e sem subir
  (leitura anterior maior ou igual) — "colocar o tablet para carregar", uma
  vez por viatura por plantão. O SAMU+ só lê a bateria quando o app cai ou
  volta: leitura pode ter horas (`bateriaEm` no painel).
- **Resumo da troca de plantão:** 07:30 e 19:30 (manda até 1 h depois, uma
  vez): sem sinal, paradas de 40+ min, bateria baixa, instáveis e, numa
  linha, as crônicas.
- **`/frota`** (no grupo da frota ou no privado do admin): problemas agudos
  por gravidade. Pesa o tempo fora de ação, seja qual for o motivo — sem
  sinal (+10) ou parada 40+ min, vale o maior; somam bateria (2 por % abaixo
  de 20) e instabilidade (metade dos minutos caídos em 3 h); USA 1,5×.
  Crônicas fora do ranking, só contadas.
- **Registro:** todo aviso — enviado ou silenciado (reincidente, surto) —
  fica em `frota_alertas` e em `[frota-alerta]` no log.
  `GET /tabela/api/frota/alertas?horas=24` devolve a contagem e as linhas,
  para calibrar os limites.

## Viatura fora de operação informada no painel (`desativacoes.ts`)

O rádio-operador, a chefia ou a enfermagem informa em "Fora de operação
agora" (aba Frota) que a viatura parou: motivo (os MESMOS códigos do
`motivo_baixa` do Huddle — falta de condutor, técnico, enfermeiro, médico;
mecânica, oxigênio, maca, monitor, rádio; outro com observação), o nome do
cabeçalho do painel e o posto. O portão do login único só diz "logado", não
quem (docs/login-unico.md, fase 2) — por isso nome + posto.

- Vale **até a virada do plantão** da viatura (07h/19h; 08h/20h nas de
  08h–20h, `TURNO_8_20` em `catalogo.ts`): o coletor
  encerra sozinho (`reativada_por = "virada do plantão"`) e manda um aviso só
  ao grupo; o que continuar fora, o plantão seguinte informa de novo.
- Até alguém **reativar** (ou a virada), conta como desativada: some de todos os avisos
  (parada de 40 min fecha na hora, queda de sinal fecha, bateria e ranking
  ignoram), mesmo transmitindo. Uma ativa por viatura (índice único).
- O grupo da frota recebe "⛔ desativada por…" e "✅ reativada por…"; o
  resumo do plantão lista as desativadas no painel, para ninguém esquecer.
- `GET /tabela/api/frota/desativacoes?horas=24`: ativas e as que começaram ou
  terminaram na janela. É o que o **Huddle do SAMU** (repo hge-huddle) lê pela
  rede Docker (`http://tabela-api-1:3000/...`, sem o portão) para chegar com
  "fora de operação" preenchido. `POST /desativacoes` e
  `POST /desativacoes/:id/reativar` (atrás do login único).
- O **Quadro Informativo** (quadro.mnrs.com.br) também lê e posta nas mesmas
  rotas, e o **Relatório da chefia** (repo `relatorio`) posta quando a chefia
  desativa ou reativa uma unidade do turno vigente. `origem` (`frota` |
  `huddle` | `quadro` | `relatorio` | `mesa`, opcional no POST, padrão
  `frota`; linha antiga sem a coluna sai como `frota`) diz onde foi informada:
  o painel mostra "informado no Quadro Informativo por Fulano" e o grupo
  "desativada no Quadro Informativo por…". O GET devolve também `origens`
  (rótulos). As telas avisam que informar num lugar vale nos outros.
- **Sem motivo**: quem posta de fora do painel (`origem` ≠ `frota`) pode mandar
  `motivos: []` — a chefia desativa num clique no Relatório, e a Mesa nem pede
  motivo. O grupo e o painel cobram ("sem motivo informado", selo âmbar);
  `POST /desativacoes/:id/motivo` (`motivos`, `observacao`, `informadoPor`)
  completa depois, do painel ou do Relatório.
- **Mesa operacional** (plantoes): base desativada pela chefia lá vira
  desativação `origem: "mesa"` aqui — o coletor lê `bases[].ativa` da rota
  `/api/servicos/quadro/plantao` a cada ciclo (`espelharMesa`, memória de
  5 min) e reativa quando a Mesa reativa. Reativada à mão aqui com a Mesa
  ainda desativada: não volta neste plantão.
- Tabela `frota_desativacoes`, criada no boot (coluna `origem` nula
  acrescentada no boot com `ADD COLUMN IF NOT EXISTS`).

## Ocorrência e MR no aviso (`ocorrencias.ts`)

A parada de 40 min diz se a viatura está **em ocorrência** (protocolo, médico
regulador, status e hora — "chegada ao hospital às 15:59") ou **sem
ocorrência** no mapa de equipes da regulação. O painel mostra o mesmo na
tabela de hospitais (coluna Ocorrência).

- Fonte: `GET http://172.23.130.87/dashmapa/mapa/refresh_maps_equipes` (sem
  login, só na rede da SMS/VPN; o magalu não alcança). `dados: null` = livre.
  O campo `medico` é o regulador (vem preenchido também em USB).
- Ponte: `scripts/mapa-equipes-coletor.mjs`, numa máquina de dentro da rede,
  lê a cada 30 s e manda a `POST /tabela/api/frota/ocorrencias` (header
  `x-mapa-token` = `MAPA_EQUIPES_TOKEN`; fora do portão no nginx). **Corta na
  origem** nome, idade, sexo e telefone do paciente e o solicitante. Endereço,
  bairro, queixa e HMA vêm, mas só para o painel (atrás do login): no
  Telegram, nunca.
- Sem envio há 5 min (coletor parado, VPN caída) ou viatura fora do mapa: o
  aviso sai sem a linha — nunca "sem ocorrência" por falta de dado — e todo o
  resto (parada, Acolhimentos, cobrança, balanço) segue igual.
  `GET /frota/diagnostico` → `mapaEquipes`.
- Ponte muda há 10 min: o admin recebe no privado ("sem dados desde…"), e
  de novo na volta (`vigiarMapa`). No Mac, com `MAPA_EQUIPES_VPN` = nome do
  serviço de VPN do macOS, o coletor derruba e sobe a VPN depois de 3 min
  sem alcançar o mapa (no máximo a cada 5 min).
- **Histórico para relatórios** (`registrarOcorrencias`, tabelas criadas no
  boot): `frota_ocorrencias` (uma linha por viatura × protocolo: MR, risco,
  abertura, endereço, bairro, queixa, HMA, primeira e última vez no mapa) e
  `frota_ocorrencia_status` (cada status com a hora e o MR da hora). Em
  `frota_permanencias`, por parada: `oc_coletas` / `livre_coletas` (coletas
  de 2 min em ocorrência / livre; sem dado do mapa não conta), `oc_protocolo`
  e `oc_mr` (os últimos vistos na parada).
- Nome da equipe ("CZ 53 (8h)") → código pela mesma `vincular` do SAMU+.

## Cruzamento com o Acolhimentos

`acolhimentos.ts` lê `GET https://acolhimentos.mnrs.com.br/api/servico/acolhimentos`
(repo `caio-olive/help-mnrs`, token `ACOLHIMENTOS_TOKEN`) e casa cada parada
do GPS com a notificação da mesma viatura no mesmo hospital cujo intervalo
(chegada → liberação) se sobrepõe, com 15 min de folga. Na linha do tempo:
faixa cinza = notificado (tique na passagem), faixa roxa = maca retida,
barra vazada = notificação sem parada no GPS, "sem notificação" = USA 40+ min
sem registro. O Acolhimentos só cobre USA. O serviço filtra pela chegada, então
a busca começa 2 h antes da parada aberta mais antiga fora da base
(`inicioBusca`), não só antes da janela pedida: senão a USA presa há mais de
3 h perde a notificação já feita e a cobrança sai para quem registrou.

## Cobrança da denúncia no grupo SAMU-Salvador (`cobrancasPendentes`)

USA parada **1h20 ou mais** (`COBRANCA_MIN`, desde 22/12/2026; antes 40 min)
em hospital (não UPA, não a própria base) **sem
notificação casada no Acolhimentos** — o mesmo `semNotificacao` da linha do
tempo. `GET /tabela/api/frota/cobrancas` devolve cada uma com o médico e o
texto pronto ("Dr(a). *Fulano*, por favor abra o aplicativo e registre a
retenção", link do app), em formatação do WhatsApp.

- **Quem entrega é o Tom** (repo TomSecretario, pm2 `tom`): busca pela porta
  local (`http://127.0.0.1:3001/tabela/api/frota/cobrancas`, sem o portão) e
  manda cada `id` (a parada) uma vez ao grupo SAMU-Salvador do WhatsApp. A
  regra e o texto moram aqui; o Tom só entrega.
- Nome: `plantoes.ts` lê `GET https://plantoes.mnrs.com.br/api/servicos/quadro/plantao`
  (header `x-escala-token` = `ESCALA_SSO_TOKEN` do plantoes, aqui
  `PLANTOES_TOKEN`; a mesma rota do Quadro). Dupla: os dois nomes. Plantões
  fora do ar: "Médico(a) da SM01".
- Acolhimentos fora do ar (ou sem `ACOLHIMENTOS_TOKEN`): 503 — ninguém é
  cobrado sem a prova de que não registrou.
- Colunas `cobranca_*` em `frota_permanencias`: sobra da primeira versão
  (Telegram, 01/10/2026), sem uso.

## Balanço da virada (`balancoPlantao`, `GET /frota/balanco`)

**Desligado no Tom desde 22/12/2026** (`TOM_CRON_BALANCO=` vazio no `.env` dele):
no grupo, só a cobrança de 1h20. A rota segue no ar.

Às 07h e às 19h o Tom busca e manda ao grupo SAMU-Salvador: viaturas (USA e
USB) 40+ min paradas em hospital (não UPA, não a própria base) nas últimas
12 h, por hospital — mais viaturas primeiro, maior espera primeiro; a que
ainda está presa na virada conta até agora (⏳). USA sem notificação no
Acolhimentos entra num convite gentil a registrar tempos e motivos, com o
nome do médico **da hora da retenção**: `gravarMedicos` grava em
`frota_permanencias.medico` o médico do Plantões quando a USA passa de 40 min
(às 07h o Plantões já mostra quem assumiu). Acolhimentos fora do ar: sai sem
o convite.

## Dados copiados (atualizar na fonte e trazer para cá)

- `catalogo.ts` — viaturas e bases: ChecagemdeBases `bot/src/data/bases.ts` e
  `src/data/coordenadas.ts`.
- `hospitais.ts` — os 11 hospitais do painel; 6 pontos do Destino, 5
  geocodificados em 29/09/2026.
- `upas.ts` — as 20 UPAs: pinos da lista "UPAs" do Google Maps
  (https://maps.app.goo.gl/ZQ2c7ZsepaxfryaE9), lida em 29/09/2026.

## Banco

`frota_permanencias` (uma linha por parada em hospital ou UPA: entrada,
última confirmação e posição, saída, motivo, quando alertou, onde o GPS parou),
`frota_alertas` (quedas de sinal, instabilidade, surto, bateria e resumos),
`frota_desativacoes` (fora de operação informada no painel), `frota_posicoes`
(rastro, 5 dias) e `frota_estado` (último vínculo).
Criadas no boot com `IF NOT EXISTS`.

## Ligar e desligar

`SAMUMAIS_TOKEN` no `.env` do compose. Vazio = coletor desligado e a aba
avisa. Ver `GET /tabela/api/frota` (atrás do login único).

## Adesão à denúncia (`adesaoDenuncias`, `GET /frota/adesao?dias=`)

Para a gestão cobrar quem não registra: cada USA 40+ min em hospital (não UPA,
não a própria base) com chegada nos últimos 1–184 dias (`periodo.ts`), `registrada` ou não no
Acolhimentos (mesmo cruzamento da linha do tempo), com o médico da hora da
retenção (`frota_permanencias.medico`, gravado desde 01/10/2026). Quem lê, pela
porta local: o painel do Acolhimentos (perfis ADMIN/COORD, 14 dias) e o ranking
de médicos do plantões → Escalas (histórico inteiro; lá a retenção é atribuída
ao médico pela ocupação da base, não pelo nome gravado aqui). O serviço do
Acolhimentos aceita 7 dias por chamada: `buscarAcolhimentos` pede em pedaços
de 6. Acolhimentos fora do ar: 503.

## Responsável de cada viatura (`responsavel`, desde 29/10/2026)

**Regra 7 (`~/Projetos/CLAUDE.md`, 22/11/2026): o informado vence a escala.**
Função por função (`equipeDe`): médico = Relatório da chefia (linha confirmada
ou editada) > Mesa do Plantões > Quadro Informativo > escala; o resto =
Relatório > Quadro > escala. Falta informada no Relatório é falta (sem nome),
nunca o escalado. Fontes: `GET relatorio.mnrs.com.br/api/servicos/equipe`
(`RELATORIO_TOKEN` = `RELATORIO_SERVICO_TOKEN` de lá) e `GET
quadro.mnrs.com.br/api/interno/equipes` (`QUADRO_TOKEN` = `QUADRO_INTERNO_TOKEN`
de lá), memória de 5 min, lidas a cada coleta. `fonte` do responsável:
`relatorio` | `quadro` | `mesa` | `escala` — só `escala` é "esperado".
`viaturas[].escala` no `GET /frota` = só a equipe ESPERADA pela escala
(`escalaAgora`), para o Quadro sugerir e o enfermeiro confirmar; nunca é
"quem está".

Para o coordenador saber de quem cobrar, cada viatura do painel traz
`responsavel: { nome, funcao, fonte }` (`equipe.ts`, pura em `responsavelDe`):

- **USA**: o médico com chegada na Mesa do Plantões (`fonte: "mesa"`, mesma
  leitura de `plantoes.ts`); sem chegada ainda, o médico que a escala espera
  (`fonte: "escala"`).
- **USB**: o técnico(a) de enfermagem que a escala espera no posto
  (`fonte: "escala"`). Condutor nunca entra.
- Escala = `GET {ESCALA_URL}/api/servicos/relatorio/turno` do escalas-e-trocas
  (posto "SM-01" → "SM01"), token `ESCALA_TOKEN` = `ESPERADOS_TOKEN` de lá,
  memória de 5 min, lida a cada coleta. Sem token ou fora do ar: USB sem nome,
  USA só com a Mesa. Motolância e fora do catálogo: `null`.

Aparece no balão do mapa e na tabela "Ambulâncias em hospital ou UPA agora";
o Workspace (samu-workspace) mostra na lista e no detalhe da aba Frota.

### Conferência do banco de horas

`POST /frota/conferir-banco-horas`, autenticado pelo token de serviço do Plantões (`PLANTOES_TOKEN`), recebe até 100 consultas de protocolo, viatura e intervalo. Retorna apenas se houve correspondência única no histórico e, quando disponível, a primeira entrada observada no raio de 150 m da própria base após a última observação da ocorrência, desde que exista uma posição anterior fora do raio. Não retorna dados clínicos; ausência ou ambiguidade não prova inexistência. O GPS tem retenção de cinco dias e a evidência não identifica quem estava na viatura. A consulta não altera saldo nem confirma saída.
