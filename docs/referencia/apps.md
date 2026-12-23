# `vssh.apps`

> Página gerada da tabela da ponte ([`api/abi.json`](../../api/abi.json)) pelo canal de publicação
> do sistema. Uma mudança se faz na fonte, `vssh-client/js/app/abi.js` do `vssh-sso`.

Um app usando outro. Quem oferece declara a capacidade em `provides` e o prefixo das rotas dela em
`capacidades`; quem usa a declara em `requires`, quando não funciona sem ela, ou em `usa`, quando
funciona. O shell faz o pedido como a mesma pessoa, depois de ela permitir, e o backend que responde
recebe `X-Vssh-Chamador` com o id de quem chamou.

## Verbos

| verbo | responde |
|---|---|
| [`vssh.apps.listar(capacidade)`](#listar) | sim, em até 5 s |
| [`vssh.apps.pedir(capacidade, caminho, opcoes)`](#pedir) | sim, em até 10 min |
| [`vssh.apps.quadro(capacidade, caminho, opcoes)`](#quadro) | sim, em até 10 min |

### `listar`

`vssh.apps.listar(capacidade)`

Os apps deste ambiente que oferecem `capacidade` (`nome/vN`), em `apps`, cada um
`{ id, nome, icone, rotulo }`, na ordem dos ids: `icone` é o endereço do ícone no portal, e `rotulo`
o que o manifesto dele declara para a capacidade, ou `null`. Nenhum app sobe e a pessoa não responde
nada. Sem quem ofereça, `apps` vem vazia. Uma capacidade que este app não declara em `requires` nem
em `usa` responde erro. Para `mcp/v1`, `apps` traz os que têm ferramentas para um agente, com a
descrição delas em `rotulo`.

Responde: uma promessa, com prazo de 5 s (ritmo `rapido`, a resposta não depende de uma pessoa).
Resposta: `{ apps: { id: string, nome: string, icone: string | null, rotulo: string | null }[] }`.
Num hiperlink: vale.
No fio: `type: "apps", op: "list"`.

| argumento | tipo | opcional | no fio |
|---|---|---|---|
| `capacidade` | `string` | não | `capacidade` |

### `pedir`

`vssh.apps.pedir(capacidade, caminho, opcoes)`

Faz um pedido HTTP ao app que oferece `capacidade` (`nome/vN`), em `caminho`, relativo ao prefixo
que ele declarou, com a consulta junto (`buscar?q=silva`). Na primeira vez que este app usa aquele,
a pessoa responde se pode, e a resposta vale até ela a revogar em Configurações. Um app parado sobe
antes do pedido. `opcoes` leva `metodo` (GET por padrão; POST, PUT, PATCH, DELETE), `corpo` (um
objeto vai como JSON), `tipo`, o Content-Type de um corpo em texto, e `app`, o id de um dos apps que
`listar` devolveu; sem `app`, o pedido vai ao primeiro. Responde `{ status, tipo, corpo }`: `corpo`
é o JSON lido quando a resposta é JSON, e o texto nos outros casos. Um caminho que sai do prefixo,
uma capacidade que o app não declara em `requires` nem em `usa`, um `app` que não a oferece e a
recusa da pessoa respondem erro, sem pedido nenhum. Na abertura de uma conversa de `agentes/v1`,
`ferramentasDe` leva até quatro ids de apps cujo servidor MCP (`contributes.mcp`) o agente também
recebe: este app declara `mcp/v1` em `usa`, a pessoa responde uma vez por app, e o `ferramentas_de`
da resposta traz os que ela permitiu.

Responde: uma promessa, com prazo de 10 min (ritmo `humano`, a resposta depende de uma pessoa).
Resposta: `{ status: number, tipo: string, corpo: any }`.
Num hiperlink: vale.
No fio: `type: "apps", op: "request"`.

| argumento | tipo | opcional | no fio |
|---|---|---|---|
| `capacidade` | `string` | não | `capacidade` |
| `caminho` | `string` | não | `caminho` |
| `opcoes` | `{ metodo?: string, corpo?: unknown, tipo?: string, app?: string, ferramentasDe?: string[] }` | sim | `opcoes` |

### `quadro`

`vssh.apps.quadro(capacidade, caminho, opcoes)`

O endereço de uma página do app que oferece `capacidade`, em `caminho` sob o prefixo dele, para este
app mostrar como painel num `<iframe>` dentro da própria janela. Responde `{ url, origem }`: `url`
vai no `src` do quadro, e `origem` é a da página, que o app confere em cada mensagem dela
(`e.origin`, com `e.source` igual ao `contentWindow` do quadro). Os portões são os de `pedir`: a
capacidade declarada, o caminho sob o prefixo e a resposta da pessoa, que vale para os dois verbos.
Um app parado sobe antes da resposta. A página do painel fica fora do ambiente: o SDK dela não fala
com o shell, `vssh.painel` traz a origem de quem a mostra, e ela conversa com esse app por
`postMessage`, no contrato da capacidade.

Responde: uma promessa, com prazo de 10 min (ritmo `humano`, a resposta depende de uma pessoa).
Resposta: `{ url: string, origem: string }`.
Num hiperlink: recusado. O painel é a página de um app com backend na estação, montada no quadro de outro app.
No fio: `type: "apps", op: "frame"`.

| argumento | tipo | opcional | no fio |
|---|---|---|---|
| `capacidade` | `string` | não | `capacidade` |
| `caminho` | `string` | não | `caminho` |
| `opcoes` | `{ app?: string }` | sim | `opcoes` |

## Eventos

Este espaço não declara eventos; `vssh.apps.ao()` recusa qualquer nome.
