# CLAUDE.md

Orientação para quem vai editar este repositório, pessoa ou agente. O que está aqui vincula; a
visão geral está no [README.md](README.md).

## O que é

O SDK do VSSH: o que o autor de um vssh-app usa para escrever, buildar e publicar um app. O
repositório é público de propósito, para que o workflow reutilizável seja chamável do CI de
qualquer repositório de app com o `github.token` padrão. Nada que exija credencial entra aqui.

O sistema (o portal, o shell, os motores) mora no repositório privado `vssh-sso`. Trabalho dele
não se planeja aqui.

## Três diretórios são gerados, e ninguém os edita

`api/`, `runtime/` e `docs/referencia/` são escritos por um job de CI do `vssh-sso` depois de
cada deploy (`scripts/gerar-sdk.js` de lá). O gerador confere o que está no destino contra os
hashes do `api/build-info.json` antes de escrever: um arquivo editado à mão para a rodada com o
nome dele na mensagem, e só um `--force` de uma pessoa passa por cima. Uma mudança que alguém
queira em `api/` se faz na fonte, no `vssh-sso`. `tests/docs-links.test.js` só confere um link
para dentro desses diretórios quando o diretório existe: um checkout anterior à primeira rodada do
canal não os tem, e a documentação autorada já aponta para eles.

`runtime/` é o pacote `vssh` em Node e em Python, copiado de `infra/sdk/` do sistema a cada
rodada: as libs de backend que todo servidor tem em `/opt/vssh/sdk`, e que os templates importam.
`scripts/ambiente-de-dev.{sh,ps1}` põem a cópia daqui no `NODE_PATH` e no `PYTHONPATH` de quem
desenvolve, e a ação composta `.github/actions/preparar-sdk` faz o mesmo no CI de um app. O que
muda para um app escrito contra o `vssh-app-toolkit` está em [MIGRATION.md](MIGRATION.md).

## O SDK web não viaja no pacote de um app

O sistema serve `_sdk/vssh.js` (a ponte `vssh.*` e o polyfill de File System Access, num arquivo
montado da tabela da ponte) e `_sdk/tuff/<arquivo>` dentro do espaço de URL de cada app. Os
templates e os exemplos incluem esses caminhos por `injectScripts`/`inject_scripts` e
`injectStyles`/`inject_styles`, sem `mounts` e sem cópia: um `_sdk/` presente no disco de um app
sairia carimbado (`?v=`) e seria uma cópia vendorizada, que é o que esta forma existe para não
ter. Fora do ambiente ninguém serve `_sdk/`, e a galeria dos templates diz isso na peça
"Ambiente"; `api/vssh.js` é o mesmo arquivo, para quem quiser servi-lo em desenvolvimento.

## Comandos

```bash
npm test            # a suíte Node (tests/); sem python3 os testes do validador se pulam
npm run test:bancada  # a bancada de um app de ponta a ponta, a pedido (ver abaixo)
npm run test:py     # os exemplos Python
```

Os testes que sobem um template ou importam o backend dele leem o runtime `vssh` do `NODE_PATH` e
do `PYTHONPATH` quando há um (`source scripts/ambiente-de-dev.sh`, ou a fonte em `infra/sdk/` de
um checkout do sistema), e da cópia gerada em `runtime/` quando não há. Um checkout esparso sem
nenhum dos dois pula esses testes dizendo o que falta.

`tests/browser/template-fora-do-ambiente.test.js` sobe o backend do template Node numa porta de
bancada (`--tcp 127.0.0.1:0`), serve `api/vssh.js` e `api/tuff/` na frente dele como o sistema
faz, e abre a página num Chrome headless. Sem Chrome ou sem `api/vssh.js` ele se pula dizendo o
que falta; `VSSH_SDK_WEB`, `VSSH_SDK_TUFF` e `VSSH_TEMPLATE_URL` apontam para outras cópias e para
um backend já de pé.

Não há dependência npm neste repositório, e é regra: a suíte é `node --test` sobre a biblioteca
padrão, e o validador do `vssh-app-publish` é Python da biblioteca padrão. Cada dependência seria
mais uma coisa a faltar num runner ou na máquina de quem desenvolve.

## Prosa: comentários, documentação e texto de interface

Toda prosa deste repositório passa pela skill [`.claude/skills/deslop`](.claude/skills/deslop/SKILL.md)
(MIT, de Stephen Turner): comentário de código, README, MIGRATION, texto que um template mostra a
uma pessoa, mensagem de commit, e este arquivo. A skill remove os padrões de escrita de modelo de
linguagem: travessão, contraste "não é X, é Y", frase curta de efeito fechando parágrafo, lista com
negrito na frente de cada item, pergunta retórica auto-respondida, voz passiva sem agente,
tricolon, seta unicode.

O catálogo de frases da skill é em inglês. Para o português valem as regras estruturais: sujeito
nomeado e voz ativa, ritmo variado, sem travessão, sem negrito na frente de item de lista, sem
contraste binário, especificidade no lugar de declaração vaga. A conferência é uma revisão com a
régua da própria skill: cinco dimensões (direção, ritmo, confiança no leitor, autenticidade,
densidade), nota de 1 a 10 em cada, e abaixo de 35 de 50 o texto volta.

Comentário e documentação descrevem o estado atual do código. O que foi diferente um dia, quando
mudou, e "atualizado em <data>" são registros do git, e ficam fora deles. Uma regra pode carregar
o motivo dela, em tempo presente, como propriedade do desenho. Texto novo nasce sob essas regras;
comentário existente muda quando alguém toca no arquivo, e aí muda o bloco inteiro de comentário
em que a pessoa mexeu.

### Desenho de interface: a direção e o filtro

O que um template, um exemplo ou a galeria desenha segue a direção do Tuff, o `DESIGN.md` que o
canal do sistema publica em `api/tuff/` (a fonte é `vssh-client/tuff/DESIGN.md` do `vssh-sso`). O
filtro são as skills do anti-slop em `.claude/skills/antislop*/` (MIT, de Miqdad Badjuber, versão
3.2.20), que o bloco no fim deste arquivo aponta. Quando o anti-slop e este arquivo divergem, este
arquivo vence: a prosa segue o `deslop` e as regras acima, e o `antislop-code` não reescreve os
cabeçalhos de seção dos comentários.

## Invariantes

Cada um destes tem um modo de falha silencioso, e é por isso que estão aqui.

- Os dois templates são o mesmo app em dois runtimes. O que eles têm em comum (`frontend/`, `ajuda/`,
  `icone/`, `configuracoes.js` e `vssh-app.json`) se edita em `scripts/fonte-dos-templates/`, e
  `node scripts/gerar-templates.js` escreve as duas cópias; uma mudança feita direto na cópia se
  perde na próxima geração. O que muda de um runtime para o outro é um `@@marcador@@` da tabela
  `VARIANTES`. O backend e os comandos de `bin/` são escritos em cada linguagem, e uma rota nova
  entra nos dois no mesmo commit. `tests/galeria-paridade.test.js` reprova a deriva.
- O `vssh-app-publish` valida contra `api/vssh-app.schema.json`. Um checkout sem `api/` cai nas
  checagens mínimas e diz isso numa anotação do run. O validador implementa um subconjunto de
  JSON Schema (type, enum, pattern, not, required, properties, propertyNames,
  additionalProperties, items, minItems/maxItems, uniqueItems, minLength/maxLength,
  minimum/maximum); um schema gerado com uma palavra-chave fora desse conjunto passa sem
  validar. `tests/publish-validacao.test.js` roda o validador de verdade contra o `api/` do
  checkout, e é o primeiro teste a olhar quando o canal trouxer um schema novo.
- Um workflow com byte de controle morre inteiro, com o GitHub apontando a linha 1.
  `tests/workflows.test.js` varre os `.yml`.
- Um diretório novo de teste Python tem de ser acrescentado ao `test:py` do `package.json`:
  `discover` não desce sozinho por `examples/*/test`.
- Todo JSON que vai para o wire usa separadores compactos nos dois runtimes dos templates, senão o
  mesmo app produz bytes diferentes conforme a linguagem.

## Testes

Um teste mede comportamento, executando. O que vincula:

- Não se escreve teste que lê o fonte como texto e afirma sobre ele (`assert.match(fonte, /…/)`,
  `css.includes('.classe')`). Uma regex sobre o fonte prova que uma linha existe: fica verde
  quando o defeito muda de casa e vermelha numa refatoração que não quebrou nada.
- Não escrever teste é um resultado permitido. Se o comportamento não dá para executar, entregue
  sem teste e diga no PR o que ficou sem cobertura e por quê.
- A exceção é a junção enumerada: um lado enumera um conjunto e exige que cada item exista do
  outro. Os arquivos que fazem isso são estes, e a lista é fechada:

  | arquivo | junção que ele fecha |
  |---|---|
  | `tests/galeria-paridade.test.js` | os dois templates e a fonte que os gera, e as rotas dos dois backends |
  | `tests/template-galeria.test.js` | a marcação, o comportamento e as rotas do template Node |
  | `tests/docs-links.test.js` | todo link e âncora de `.md` e o arquivo e o cabeçalho que existem |
  | `tests/workflows.test.js` | os `.yml` e os bytes que o YAML aceita |

  Acrescentar um arquivo a ela é decisão de quem mantém o repositório, em PR separado da mudança
  que a motivou.

Rode o que a sua mudança alcança, com `node --test --test-concurrency=1 --test-timeout=120000
<arquivos>`; `npm test` inteiro é para antes de abrir o PR, e o CI roda de qualquer forma.

## Onde cada coisa mora

| Preciso mexer em... | Arquivo(s) |
|---|---|
| O contrato do manifesto | `api/vssh-app.schema.json`, gerado: a fonte é `schema/` do `vssh-sso` |
| Validação e empacotamento de um app | `scripts/vssh-app-publish` (o validador é o heredoc Python) + `tests/publish-validacao.test.js` |
| A versão interna e a publicação em mais de um repositório (empacotar uma vez, enviar a cada um, a conferência da interna) | as seções `3` e `3b` do mesmo script e a função `enviar_lote` dele + o job `enviar` de `.github/workflows/_publish-app-reusable.yml` + `tests/publish-interna.test.js` (dois repositórios de mentira no papel dos sítios); o guia são as seções "As duas versões" e "Mais de um repositório" de `docs/guias/publicar.md` |
| O pacote de um app compilado (o que o CI do app construiu entra mesmo ignorado pelo git) | a opção `--construido` do `vssh-app-publish` + o input `artefato` do `_publish-app-reusable.yml` + os dois últimos casos de `tests/publish-interna.test.js`; o guia é a seção "Um app compilado" de `docs/guias/publicar.md` |
| Publicar um motor de app (`motores` no manifesto) | `scripts/vssh-motor-publish` + `.github/actions/publicar-motor/` + `tests/publish-motor.test.js`; o guia é `docs/guias/motor.md` |
| O portão de versão das libs | a seção `2b` do mesmo script + `tests/publish-libs-gate.test.js` |
| A ponte de um app (os nomes do SDK web que a janela chama, carimbados em `ponte` no pacote) | a seção `2e` do mesmo script, que lê o frontend contra `api/superficie.json` (gerado) + `tests/publish-ponte.test.js` (o publish inteiro contra um Worker de mentira); o guia é a seção "A ponte" de `docs/guias/publicar.md` |
| Os nomes do Tuff de saída (o aviso nos 90 dias do `de_saida` e a recusa depois deles) | a seção `2f` do `vssh-app-publish`, que lê `api/tuff/contrato.json` (gerado) ou o de `VSSH_SDK_TUFF` + os casos dela em `tests/publish-ponte.test.js`; a regra é a seção "O contrato com os apps" de `docs/aparencia/o-tuff.md` |
| O ícone e o ladrilho de um app (montar das camadas de `icone`, medir o glifo na grade, enviar) | `scripts/montar-icone.mjs` (importa `api/icone/composicao-de-icone.ts`, gerado, o mesmo arquivo do portal) + as seções `2d` e `3b` do `vssh-app-publish` e o envio em `enviar_lote` + `tests/publish-icone.test.js` (o publish inteiro contra um Worker de mentira); o guia é `docs/guias/icone.md` |
| A ajuda de um app (compilar, nível, regra dos oficiais, envio) | `scripts/compilar-ajuda.mjs` (importa `api/ajuda/compilador-da-ajuda.ts`, gerado, o mesmo arquivo do portal) + a seção `2c` do `vssh-app-publish` e o envio em `enviar_lote` + os casos da ajuda em `tests/publish-validacao.test.js` + `tests/publish-ajuda.test.js` (o publish inteiro contra um Worker de mentira); o guia é `docs/guias/ajuda.md` |
| O palco de um app (as figuras da ajuda, os rótulos conferidos, a ponte: os níveis 3 e 4) | `scripts/palco-do-app.mjs` (sobe o backend, abre a janela num quadro de bancada com o SDK de `api/`, acha os alvos pelo SDK web da janela e executa os passos com o clique de verdade e pelo `ajuda-fazer`; a cena do `ajuda/palco.mjs` de um app prepara a HOME e os dados e diz o que a ponte responde) + `scripts/navegador.cjs` (o cliente CDP, que a bancada de navegador também usa) + `tests/browser/palco-do-app.test.js` |
| A bancada de um app (as cenas na janela, a comparação, o A/A, a calibração da CPU) | `scripts/vssh-bancada.mjs` + `scripts/janela-de-bancada.mjs` (a janela de pé no quadro de bancada, a mesma do palco) + o perfil `placa` de `scripts/navegador.cjs` + `.github/workflows/_bancada-app-reusable.yml` + `tests/browser/vssh-bancada.serial.js` (roda sozinho e a pedido: `npm run test:bancada`, ou o `.github/workflows/faixa.yml` pelo "Run workflow" ou pelo rótulo `faixa` num PR; quem mexe na bancada o pede antes de integrar) com o app de `tests/fixtures/app-de-bancada/`; o guia é `docs/guias/bancada.md` |
| As figuras de um app com dois Tuffs (a mudança no Tuff do sistema vista na janela de cada app, antes do deploy) | `scripts/tuff-antes-e-depois.mjs` (roda o palco do app com cada cópia do Tuff em `VSSH_SDK_TUFF`, a de antes duas vezes para achar a figura instável, e compara as figuras pixel a pixel num Chrome) + os casos dele em `tests/browser/palco-do-app.test.js`; o contrato dos nomes é `api/tuff/contrato.json`, gerado; o guia é `docs/guias/figuras-com-dois-tuffs.md` |
| O reusable que o CI de um app chama | `.github/workflows/_publish-app-reusable.yml` |
| Publicar os templates e exemplos daqui | `.github/workflows/publish-apps.yml` (pede o secret `VSSH_REPO_PUBLISH_TOKEN` e a var `VSSH_REPO_API`) |
| O CI deste repositório | `.github/workflows/ci.yml` |
| Os templates | `scripts/fonte-dos-templates/` (o que os dois têm em comum) + `scripts/gerar-templates.js` (escreve as cópias) + `templates/hello-vssh-app{,-node}/` (os backends e o `bin/` de cada linguagem) + `tests/galeria-paridade.test.js` + `tests/template-galeria.test.js` + `tests/browser/template-fora-do-ambiente.test.js` (o SDK de verdade, num Chrome) + `tests/browser/palco-do-app.test.js` (a ajuda do template executada) + `tests/template-banco.test.js` (a peça do banco nos dois backends, de pé) |
| Os exemplos | `examples/palco/` (testes em `examples/palco/test/`, e a conexão que cai no meio da mídia em `tests/browser/palco-sem-conexao.test.js`), `examples/lupa/` (testes em `examples/lupa/test/`; a conexão que cai em `tests/browser/lupa-sem-conexao.test.js`; o PDF pesado, desenhado na estação, é `backend/paginas.py` + `frontend/paginas-da-estacao.js` + `tests/browser/lupa-pdf-pesado.test.js`; o texto das páginas escaneadas e das fotos, lido pelo Tesseract da estação, é `backend/texto.py` + `frontend/texto-da-estacao.js`, no mesmo teste; e o que muda no pdf.js está em `frontend/vendor/pdfjs/ALTERACOES.md`), `examples/print-engine/` (`tests/browser/print-engine.test.js`, o motor de pé com um Chrome) |
| Conceitos, guias e a aparência (o Tuff) | `docs/`; `docs/aparencia/` é autorado, e o que ele cita (classe `tuff-*`, ícone `#ico-*`) é conferido no build do site contra `api/tuff/` |
| O site da documentação | `scripts/gerar-site.js` (o Markdown que ele aceita, mais as cercas `html vivo` e `tuff-icones`), `scripts/realce.js` (o realce, uma tabela de regras por linguagem), `site/` (índice, folha, busca), `.github/workflows/site.yml`; `tests/site.test.js` gera o site de verdade e mede a saída |
| O emulador | `emulador/`, na etapa seguinte |

<!-- antislop:start -->
## antislop

Para trabalho de interface, de texto, de acessibilidade, de layout em várias larguras ou de
comentário de código, leia o núcleo (`.claude/skills/antislop/SKILL.md`) e então a skill da tarefa:

- interface: `.claude/skills/antislop-ui/SKILL.md`
- texto: `.claude/skills/antislop-copywriting/SKILL.md`
- pessoas (contraste, teclado, foco, estados): `.claude/skills/antislop-human/SKILL.md`
- larguras e toque: `.claude/skills/antislop-layoutmobile/SKILL.md`
- comentários de código: `.claude/skills/antislop-code/SKILL.md`

A direção é `api/tuff/DESIGN.md`. Neste repositório o modo do anti-slop é `during` quando a tarefa
constrói ou muda interface, e `after` quando ela pede a revisão do que existe. Esta linha é a
escolha explícita da sessão, e o núcleo não precisa perguntar; ele anuncia o modo uma vez, como
manda a seção "Two Usage Modes" dele.

Para atualizar, troque as seis pastas pelas da versão nova de `miqdadbadjuber/anti-slop` e leia o
que mudou antes do commit, porque uma skill é instrução para o agente.
<!-- antislop:end -->
