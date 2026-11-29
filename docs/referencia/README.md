# Referência

> Páginas geradas pelo canal de publicação do sistema, a partir da tabela da ponte, do schema do
> manifesto e do lançador de apps. Uma mudança se faz na fonte, no `vssh-sso`.

## A ponte, espaço a espaço

A superfície que o SDK web (`_sdk/vssh.js`) expõe a um app com janela: `vssh.<espaco>.<verbo>()`
para pedir, `vssh.<espaco>.ao('<evento>', cb)` para ouvir. 16 espaços, 100 verbos e 24 eventos.

| espaço | verbos | eventos | o que cobre |
|---|---|---|---|
| [`vssh.app`](app.md) | 7 | 3 | Quem o app é e em que ambiente ele está: as capacidades do shell, os verbos disponíveis, o título que a janela mostra e a rota que a sessão restaura. |
| [`vssh.janela`](janela.md) | 14 | 6 | A janela do app: controlada em runtime pelo app que a ocupa, e declarada no manifesto para quem a abre. |
| [`vssh.arquivos`](arquivos.md) | 29 | 3 | Ler e escrever com o consentimento do usuário, escolher, vigiar, abrir, abrir com, arrastar, e a área de transferência de arquivos. |
| [`vssh.avisos`](avisos.md) | 6 | 3 | Notificação, aviso efêmero, atividade em curso e bandeja, para um app com janela aberta. |
| [`vssh.dialogos`](dialogos.md) | 7 | 1 | Os diálogos do sistema e o menu de contexto, desenhados pelo shell com os dados que o app manda. |
| [`vssh.segredos`](segredos.md) | 3 | 0 | O cofre: o app pede uma credencial pelo nome, o shell mostra o campo e grava, e o valor nunca passa pelo app. A pessoa confere, troca e apaga o que guardou no Chaveiro, a janela do ambiente que lista as credenciais de todo app. |
| [`vssh.salas`](salas.md) | 12 | 1 | As salas de edição: várias pessoas no mesmo documento Yjs, com o portal de relé. Toda sala é de um app, e daqui o app só alcança as dele. Quem conecta o documento é `vssh.salas.entrar(id, { Y, awarenessProtocol })`, o provedor do SDK, que pede um `bilhete` a cada conexão; os verbos abaixo são a lista, a criação, quem entra, os avisos e o bilhete. |
| [`vssh.apps`](apps.md) | 2 | 0 | Um app usando outro. Quem oferece declara a capacidade em `provides` e o prefixo das rotas dela em `capacidades`; quem usa a declara em `requires`, quando não funciona sem ela, ou em `usa`, quando funciona. O shell faz o pedido como a mesma pessoa, depois de ela permitir, e o backend que responde recebe `X-Vssh-Chamador` com o id de quem chamou. |
| [`vssh.pessoas`](pessoas.md) | 3 | 0 | As pessoas do ambiente, para compartilhar uma sala. Cada pessoa é `{ usuario, nome, login, iniciais }`, e o `usuario` é o que os verbos de `vssh.salas` recebem. O e-mail de ninguém sai daqui. |
| [`vssh.configuracoes`](configuracoes.md) | 3 | 0 | A seção que o app traz a Configurações do ambiente (`contributes.settings`). Um app que a declara opcional (`contributes.settingsOptIn`) a liga e desliga daqui, de dentro dele; a escolha é por usuário e acompanha a pessoa. |
| [`vssh.midia`](midia.md) | 3 | 2 | O que o app está tocando, o transporte que ele sabe fazer e o volume que o usuário deixou para ele. |
| [`vssh.impressao`](impressao.md) | 1 | 0 | Imprimir pela tela do sistema: o app pede, e quem escolhe a impressora e confirma é o usuário. |
| [`vssh.ajuda`](ajuda.md) | 6 | 4 | A ajuda do app na Ajuda do ambiente. O app abre um tópico dele; o resto o SDK faz sozinho dentro do quadro: acha o controle que um passo aponta, avisa quando a pessoa faz o gesto do Passo a passo, e diz o que é o controle clicado no modo "O que é isto?". Quem desenha o holofote é o shell, sobre o retângulo que o quadro devolve. |
| [`vssh.aparelho`](aparelho.md) | 1 | 1 | O aparelho em que a pessoa usa o ambiente, na língua das classes da Aferição: o que ele faz bem em cada experiência, contra um computador de referência, e a memória que o app pode usar nele. O app escolhe o que fazer por isso, sem medir o aparelho sozinho. |
| [`vssh.desempenho`](desempenho.md) | 2 | 0 | O que o app mede no aparelho de quem usa, entregue à equipe que cuida do VSSH, para a página Desempenho do painel admin. As medidas do dia a dia (`registrar`) vão com o campo do ambiente, contadas por classe do aparelho; o resultado de uma bancada (`mandarMedida`) só sai com a confirmação da pessoa, num diálogo que o shell abre. |
| [`vssh.gpu`](gpu.md) | 1 | 0 | O recurso que o sistema arbitra ao subir o app. O manifesto declara o que o app precisa em `recursos.gpu.modo`; quem decide, com o que o servidor tem, é o `vssh-app-run`, e o app pergunta o que recebeu sem conhecer `CUDA_VISIBLE_DEVICES` nem o inventário do servidor. |

## O manifesto e o ambiente

| página | o que cobre |
|---|---|
| [O manifesto](manifesto.md) | O `vssh-app.json` campo a campo, do schema: tipo, obrigatoriedade, padrão, valores e a descrição de cada um. |
| [O ambiente do backend](ambiente.md) | As variáveis que o lançador exporta ao backend e os arquivos de `~/.vssh-apps/<id>/`. |
| [O manifesto de um hiperlink](hiperlink.md) | O manifesto PWA de uma plataforma aberta como hiperlink e o membro `vssh` dele, campo a campo: o que o portal lê, o que ele recusa e o que ignora. |
| [A ajuda de um app](formato-da-ajuda.md) | O frontmatter de um tópico, as ações de um passo, as superfícies que o `cobre` nomeia, e os tópicos e os termos do ambiente que um link do app alcança. |

## Os artefatos de que estas páginas saem

[`api/abi.json`](../../api/abi.json) é a tabela da ponte como dado; [`api/vssh.d.ts`](../../api/vssh.d.ts)
são os typings gerados dela; [`api/vssh-app.schema.json`](../../api/vssh-app.schema.json) é o schema
do manifesto. O [`api/build-info.json`](../../api/build-info.json) ao lado diz de qual versão do shell
tudo isso veio.
