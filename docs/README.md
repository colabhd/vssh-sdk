# SDK do VSSH: conceitos e guias

Este portal é para quem vai escrever um vssh-app: um pacote com frontend HTML e backend próprio,
instalado num servidor Linux do VSSH e aberto como uma janela do ambiente. Serve também a quem
mantém uma plataforma web que entra no ambiente como hiperlink, pela URL dela, sem pacote. O
público são as pessoas da casa e os parceiros que escrevem apps para pesquisa. O tom é de manual.

O portal tem quatro seções. A referência é gerada pelo sistema a partir da tabela de exportação
da ponte, verbo a verbo, e ninguém a edita. As três seções autoradas estão aqui: os conceitos, que
dizem como o sistema é, os guias, que levam do zero a um app funcionando, e a aparência, que
documenta o Tuff, o ambiente visual que um app recebe pronto.

## Referência

A referência mora em [`referencia/`](referencia/README.md): um capítulo por espaço da API
(`vssh.app`, `vssh.janela`, `vssh.arquivos`, `vssh.avisos`, `vssh.dialogos`, `vssh.segredos`,
`vssh.midia`, `vssh.impressao`, `vssh.gpu`, `vssh.configuracoes`, `vssh.salas`, `vssh.pessoas`,
`vssh.apps`), com a assinatura de cada verbo, o que ele responde, se ele vale num hiperlink, e
os eventos que o shell manda de volta. Ao lado ficam o `vssh-app.json` campo a campo, o ambiente
do backend, [o manifesto de um hiperlink](referencia/hiperlink.md) e [o formato da ajuda de um
app](referencia/formato-da-ajuda.md). O canal de publicação do
sistema a escreve depois de cada deploy, junto de [`api/`](../api/) e [`runtime/`](../runtime/);
uma correção nela se faz na descrição do verbo, na tabela do sistema, e chega aqui na rodada
seguinte.

## Conceitos

| página | o que ela promete |
|---|---|
| [O que é um vssh-app](conceitos/o-que-e-um-vssh-app.md) | Onde cada peça de um app roda (navegador, portal, servidor), o que o ambiente oferece a ela e o que o SDK expõe. |
| [As duas famílias](conceitos/as-duas-familias.md) | A diferença entre um app embutido e um instalado, quem carimba a família e por que o menu lista as duas do mesmo jeito. |
| [O manifesto](conceitos/o-manifesto.md) | O que cada campo do `vssh-app.json` declara, o que o ambiente faz com a declaração e por que campo desconhecido é recusado. |
| [Ciclo de vida](conceitos/ciclo-de-vida.md) | O que acontece entre o clique no ícone e o backend de pé, quem o mantém vivo, como ele é sondado e o que muda ao fechar a última janela. |
| [Atribuição](conceitos/atribuicao.md) | Como o ambiente sabe de quem é cada processo do servidor, pela marca `VSSH_APP_ID`, e o que isso decide no gerenciador de tarefas. |
| [A janela](conceitos/a-janela.md) | O que a janela de um app é para o shell, o que o manifesto declara dela, o que o app controla em runtime e o que o ambiente nunca entrega. |
| [Consentimento](conceitos/consentimento.md) | O modelo de grants: o que o app alcança no filesystem do usuário, quem concede, onde o grant mora e o que ele protege. |
| [O que o sistema garante](conceitos/o-que-o-sistema-garante.md) | As garantias com que um app pode contar, e a fronteira exata de cada uma. |

## Guias

| página | o que ela promete |
|---|---|
| [O primeiro app em Python](guias/o-primeiro-app-python.md) | Um app Python de pé no servidor e aberto no menu do ambiente, com log e healthcheck, a partir do template deste repositório. |
| [O primeiro app em Node](guias/o-primeiro-app-node.md) | O mesmo app, em Node. |
| [O ambiente de desenvolvimento](guias/ambiente-de-desenvolvimento.md) | Rodar e testar o backend de um app fora do servidor: o runtime no caminho, a porta de bancada, o token e o `/saude`, o SDK web sem o shell, e o mesmo arranjo no CI. |
| [Uma janela](guias/uma-janela.md) | Título, tamanho, controles, várias janelas sobre um backend, restauração de sessão e a barra de título desenhada pelo app. |
| [O ícone do app](guias/icone.md) | As camadas que o ambiente monta, o glifo na grade de 64, a luz do alto à esquerda, o fundo próprio, como exportar do Figma e do Inkscape, e o que o publish confere. |
| [Arquivos com consentimento](guias/arquivos-com-consentimento.md) | Ler e gravar na home do usuário pela File System Access API, reabrir o que já foi concedido, vigiar mudanças e arrastar arquivos nas duas direções. |
| [Avisos e atividades](guias/avisos-e-atividades.md) | Escolher entre notificação, aviso efêmero e atividade, e emitir cada um com janela aberta ou de um backend sem janela. |
| [GPU](guias/gpu.md) | O que `recursos.gpu.modo` declara, o que o lançador faz com isso, e como o backend e a janela perguntam o que receberam por `vssh.gpu`. |
| [O banco do app](guias/banco.md) | Guardar dados estruturados num SQLite por pessoa e por app, que o runtime abre e migra: as migrações para a frente, ler e escrever, a transação e a cópia para exportar, em Python e em Node. |
| [Trabalho longo](guias/trabalho-longo.md) | Rodar um trabalho de minutos ou horas na estação ou na fila com o mesmo código, com progresso, fim no sino, cancelamento e retomada depois de um reinício. |
| [Um app colaborativo](guias/um-app-colaborativo.md) | Duas pessoas no mesmo documento do app, cada uma na própria estação, pelas salas do portal: o Yjs do app ligado à sala, o estado da conexão, a presença, o convite, a menção, e o backend entrando como a dona. |
| [Um comando no terminal](guias/comandos.md) | Pôr um comando do app no Terminal de quem o instala: `contributes.comandos`, o arquivo que roda, o backend ligado antes e o `servidor.pedir`, o programa de terminal no menu iniciar, e a bancada fora do ambiente. |
| [Chamar outro app](guias/chamar-outro-app.md) | Usar o que outro app instalado oferece por uma capacidade com versão, e oferecer uma: `provides`, `requires` e `capacidades` no manifesto, `vssh.apps.pedir` na página, e o consentimento da pessoa no meio. |
| [Os modelos da instituição](guias/modelos-da-instituicao.md) | Conversar com os modelos que a instituição hospeda por `recursos.llm`: o fluxo, as ferramentas, imagem e áudio na pergunta, a transcrição, os embeddings, a Messages e a Responses, e os erros do `llm/v1`. |
| [Mandar para as notas](guias/mandar-para-as-notas.md) | Um trecho do seu app numa nota nova, na nota de hoje ou ao fim de uma nota que a pessoa escolhe, pelo contrato `notes/v1` que o Lapis oferece. |
| [Uma plataforma como hiperlink](guias/uma-plataforma-como-hiperlink.md) | Pôr no menu do ambiente uma plataforma web que já roda no domínio dela: o manifesto PWA com o membro `vssh`, o quadro, o cadastro, o SDK carregado do portal com o aperto de mão, e o que a ponte alcança dali. |
| [Métricas e erros](guias/metricas-e-erros.md) | Contar e medir o que o backend faz, mandar exceções ao log do ambiente por `vssh.metricas` com `recursos.metricas`, o erro da janela que o SDK web já relata sozinho, e o que um rótulo pode carregar. |
| [Um motor fora do pacote](guias/motor.md) | Entregar ao servidor o que o app usa e não cabe no pacote (um ambiente com PyTorch, os pesos de um modelo), baixado uma vez por servidor e achado por `VSSH_MOTOR_<NOME>`. |
| [A ajuda do seu app](guias/ajuda.md) | Um livro do app na Ajuda do ambiente: a pasta de tópicos, o que o `cobre` declara e o nível que sai dele, os passos que apontam a sua janela, `vssh.ajuda.abrir`, e o que o publish confere. |
| [A bancada do seu app](guias/bancada.md) | As cenas que medem a janela no aparelho fraco, o "Medir este aparelho" que roda as mesmas cenas, e a comparação de cada PR com a base no CI, com a CPU calibrada no Celeron de referência. |
| [As figuras de um app com dois Tuffs](guias/figuras-com-dois-tuffs.md) | Rodar o palco de um app com o Tuff publicado e com o Tuff de uma mudança, e ler as figuras que mudaram, os passos que pararam e as figuras instáveis; o roteiro de quem muda o Tuff no sistema. |
| [Publicar](guias/publicar.md) | Empacotar, publicar no repositório de artefatos e instalar num servidor, por CI ou à mão. |

## Aparência

| página | o que ela promete |
|---|---|
| [O Tuff](aparencia/o-tuff.md) | O que o ambiente visual é, o que chega a um app em `_sdk/tuff/`, a camada que deixa o app vencer, o contrato dos nomes que não saem, a cor de destaque, e a régua do que é do Tuff e do que é do desktop. |
| [Tokens](aparencia/tokens.md) | A paleta, o texto, o destaque que muda em runtime, os status, a tipografia e as medidas, token a token. |
| [Componentes](aparencia/componentes.md) | Painel, botões, campos, switch, linha de configuração, controle segmentado, estado, dica, vazio, espera e ícones, cada um com a amostra viva e o markup. |
| [Listas e navegação](aparencia/listas-e-navegacao.md) | Lista, chave e valor, barra de ferramentas, a gaveta de navegação e o `TuffGaveta`, busca, detalhe e tooltip. |
| [A moldura](aparencia/moldura.md) | As cinco regiões de um app de lista e detalhe, as três formas da janela larga ao celular, o `TuffApp`, o toque e o que o app ainda adapta por conta própria. |
| [Mídia](aparencia/midia.md) | Palco, chrome, trilha, transporte, forma de onda, grade virtualizada, tira e visor, e o `TuffMidia` que os liga. |
| [Ícones](aparencia/icones.md) | Como se usa um ícone do sprite, e a grade com todos os que existem, lida do sprite no build. |

A galeria com todos os componentes numa página só, para julgar olhando, continua em
[`api/tuff/docs/componentes.html`](../api/tuff/docs/componentes.html).

## Sobre os nomes dos verbos

Os nomes públicos da API são em português, um espaço por assunto: `vssh.app`, `vssh.janela`,
`vssh.arquivos`, `vssh.avisos`, `vssh.dialogos`, `vssh.segredos`, `vssh.midia`, `vssh.impressao`,
`vssh.gpu`, `vssh.configuracoes`, `vssh.salas`, `vssh.pessoas`, `vssh.apps`, `vssh.ajuda`,
`vssh.aparencia`, `vssh.aparelho` e `vssh.desempenho`. O SDK servido pelo sistema em `_sdk/vssh.js`
os expõe. Os verbos recebem os argumentos por posição; a forma de assinar um evento é `vssh.<espaco>.ao('<evento>', cb)`.

A referência gerada é a fonte dos nomes e das assinaturas. Onde uma página deste portal divergir
dela, vale a referência. Um app escrito para o `vssh-app-toolkit` fala outros nomes, em inglês
(`vssh.notify`, `vssh.pickFile`), e a correspondência, verbo a verbo, está no
[`MIGRATION.md`](../MIGRATION.md).

Quatro espaços aparecem só como desenho, com a etapa em que entram escrita ao lado: `vssh.rede`,
`vssh.filas`, `vssh.terminal` e `vssh.processos` (etapa 7). Nenhum deles existe no sistema de
hoje, e nenhum guia depende deles.

## Onde estão as fontes

O sistema é o repositório privado `vssh-sso`; o autor de app enxerga o que o sistema gera aqui
(`api/`, `runtime/`, `referencia/`) e o que as pessoas escrevem aqui: os dois templates, os
exemplos, o script de publicação e estas páginas. As libs de backend são o runtime `vssh` de
`runtime/`, que todo servidor tem em `/opt/vssh/sdk`; o que muda para um app escrito contra o
toolkit antigo está no [`MIGRATION.md`](../MIGRATION.md).
