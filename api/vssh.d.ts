// Os typings do SDK web de um vssh-app (`_sdk/vssh.js`), gerados da tabela da ponte
// (`api/abi.json`) pelo canal de publicação do sistema. Uma mudança se faz na fonte,
// `vssh-client/js/app/abi.js` do `vssh-sso`.
//
// Este arquivo declara globais, sem `import` nem `export`: o SDK entra por `<script>` e escreve
// `window.vssh`. Basta ele estar no `include` do `tsconfig.json` do app, ou numa diretiva
// `/// <reference path="caminho/para/vssh.d.ts" />`, para `vssh.` completar no editor.
//
// Um verbo que responde é uma promessa do tipo que a tabela declara em `resposta`. Um que não
// responde é um disparo, `void`. `ao` aceita só os eventos que o espaço declara, e entrega ao
// `cb` o objeto com os campos de cada um.

declare namespace vssh {
  /**
   * Quem o app é e em que ambiente ele está: as capacidades do shell, os verbos disponíveis, o
   * título que a janela mostra e a rota que a sessão restaura.
   */
  namespace app {
    /**
     * O aperto de mão com que o SDK confirma que está numa janela do ambiente, antes de assumir os
     * links, o `window.open` e o menu de contexto da página. O SDK o manda sozinho ao carregar; a
     * resposta vem da origem do shell, e é dela que ele passa a conferir as mensagens. Traz também
     * os tokens de destaque do ambiente.
     */
    function ola(): Promise<{ origem: string, tokens: Record<string, string>, idioma: 'pt-BR' | 'en' | 'es' }>;
    /**
     * O bilhete com que uma plataforma aberta como hiperlink reconhece a pessoa:
     * `{ bilhete, expira }`, um JWT RS256 de 60 s que o portal assina para a origem da plataforma.
     * O backend dela o confere pela chave em `/.well-known/jwks.json` do portal (`typ`
     * `vssh-bilhete+jwt`, `aud` na origem dela, o `jti` guardado até o `exp`) e abre a sessão
     * própria. Antes de emitir, o portal confere a política da aplicação da plataforma no
     * Authentik. Só a janela de um hiperlink recebe o bilhete; um vssh-app roda na estação, como a
     * pessoa.
     */
    function identidade(): Promise<{ bilhete: string, expira: string }>;
    /**
     * O ambiente em que o app está: o cliente que serve o shell (`host`: `navegador`,
     * `cliente-de-desktop` ou `chromeos`; `none` fora do ambiente), o build do shell
     * (`shellVersion`, um hash que identifica o que a aba baixou e que um relato de erro cita; ele
     * não se compara) e a lista de verbos e eventos desta tabela. Com a lista, o app decide sozinho
     * se o shell em que caiu tem o que ele precisa.
     */
    function capacidades(): Promise<{ host: 'navegador' | 'cliente-de-desktop' | 'chromeos' | 'none', shellVersion: string | null, verbos: string[], eventos: string[] }>;
    /**
     * O idioma ativo do ambiente (`pt-BR`, `en` ou `es`). Também chega no aperto de mão (`ola`) e
     * pelo evento `idioma` quando a pessoa troca nas Configurações.
     */
    function idioma(): Promise<{ idioma: 'pt-BR' | 'en' | 'es' }>;
    /**
     * O título que a janela mostra na barra de título, na barra de tarefas e no Alt+Tab. O app o
     * reporta sempre que o dele muda; o shell corta em 200 caracteres.
     */
    function titulo(titulo: string): void;
    /**
     * Onde o app está, para a sessão o reabrir no mesmo lugar: um caminho dentro do app, que o
     * ambiente cola na URL quando restaura a janela. Uma rota que sai do app (um esquema, um
     * caminho absoluto, um `..`) é recusada no console, sem resposta.
     */
    function lembrarRota(rota: string): void;
    /**
     * Um erro do app, para o log do ambiente, onde quem mantém o sistema o lê ao lado do que
     * aconteceu no portal. O SDK chama este verbo sozinho a cada exceção sem tratamento e a cada
     * promessa rejeitada sem `catch` dentro do app; o app o chama com `tipo: 'relatado'` para um
     * erro que ele mesmo tratou e quer registrar. O shell carimba o id do app, corta a mensagem em
     * 1000 caracteres e a pilha em 8000, tira a query da fonte, e manda o mesmo erro uma vez a cada
     * dez minutos.
     */
    function relatarErro(mensagem: string, pilha?: string, fonte?: string, linha?: number, coluna?: number, tipo?: 'erro' | 'rejeicao' | 'relatado'): void;

    /** Os eventos deste espaço, e o que cada um entrega ao `cb` de `ao`. */
    interface Eventos {
      /**
       * Os tokens de destaque do ambiente, quando a pessoa troca a cor. Chega a quem não alcança o
       * documento do shell, que é a página de outra origem.
       */
      aparencia: { tokens: Record<string, string> };
      /**
       * O novo idioma do ambiente (`pt-BR`, `en` ou `es`), emitido quando a pessoa troca a
       * preferência em Configurações.
       */
      idioma: { idioma: 'pt-BR' | 'en' | 'es' };
      /**
       * O contexto com que o app foi aberto ("abrir aqui", "abrir com", um item da jump list).
       * Chega depois do load, e de novo quando uma ação alcança uma janela que já está aberta.
       * `item` é o `id` do item de `contributes.contextMenu` que a pessoa clicou, e é por ele que
       * um app com mais de um item no mesmo arquivo sabe qual foi. `pagina` é a página em que outro
       * app pediu o arquivo (`arquivos.abrir`), num PDF. Com `tipo: 'arquivo'`, o arquivo chega já
       * concedido ao app, como se a pessoa o tivesse escolhido no seletor: o app lê e grava nele
       * pelos verbos de `arquivos`. Uma pasta não é concedida.
       */
      abertura: { caminho?: string; url?: string; tipo?: 'arquivo' | 'pasta' | 'url'; rota?: string; item?: string; pagina?: number };
    }
    /** Assina um evento deste espaço e devolve a função que cancela a assinatura. */
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * A janela do app: controlada em runtime pelo app que a ocupa, e declarada no manifesto para quem
   * a abre.
   */
  namespace janela {
    /**
     * Outra janela deste app, e a rota decide o que vai dentro dela: sem rota, uma cópia da mesma
     * página; com rota (`?painel=notas`), um painel ou um segundo documento. O backend continua
     * sendo um só, e a janela nova leva o título e o ícone do app. O shell recusa uma rota que sai
     * do app (um esquema, um caminho absoluto, um `..`) e responde `false`.
     */
    function abrir(rota?: string, titulo?: string, largura?: number, altura?: number): Promise<boolean>;
    /** Recolhe a janela para a barra de tarefas. Uma janela já minimizada fica como está. */
    function minimizar(): void;
    /**
     * O SDK chama este verbo sozinho com as teclas que são do ambiente inteiro (Alt+Tab, Alt+F4,
     * F11, Ctrl+Shift+Esc, as combinações com Super e, fora de um campo de texto, Alt+[, Alt+],
     * Alt+= e Alt+-). O shell só as aceita da janela em foco. Um app que trata a tecla por conta
     * própria (`preventDefault` no `keydown`) fica com ela.
     */
    function tecla(key: string, code?: string, alt?: boolean, ctrl?: boolean, shift?: boolean, meta?: boolean, solta?: boolean): void;
    /** Ocupa a área de trabalho inteira. Uma janela já maximizada fica como está. */
    function maximizar(): void;
    /**
     * Devolve a janela ao tamanho normal: tira da barra de tarefas a que está minimizada, e
     * desmaximiza a que está maximizada.
     */
    function restaurar(): void;
    /** Traz a janela para a frente das outras e lhe dá o foco. */
    function focar(): void;
    /**
     * Fecha a janela pelo mesmo caminho do botão de fechar, sem passar por `perguntarAoFechar`.
     * Quando ela é a última do app, o backend segue o que `backend.aoFechar` declara no manifesto.
     */
    function fechar(): void;
    /**
     * Como a janela está agora: `maximizada`, e `encaixe` com a zona da tela que ela ocupa (`left`,
     * `top-right`, ...) ou `null`. É para quem desenha a própria barra de título e mostra o botão
     * de restaurar no lugar do de maximizar; as mudanças seguintes chegam pelo evento `estado`.
     */
    function estado(): Promise<{ maximizada: boolean, encaixe: string | null }>;
    /**
     * Com `ligado`, fechar a janela pelo botão, pelo menu ou pela barra de tarefas não fecha: o
     * shell manda `fechamentoPedido` ao app, que pergunta o que precisar e chama `fechar()` quando
     * for o caso. É para quem tem o que perder, como um documento que nunca foi salvo, e se desliga
     * quando deixa de ter. Um app que não responde ao pedido não prende a janela: a pessoa que
     * tenta fechar de novo, alguns segundos depois, recebe do shell a escolha de fechar mesmo
     * assim.
     */
    function perguntarAoFechar(ligado: boolean): void;
    /**
     * Começa a arrastar a janela a partir de um ponto do documento do app, para quem declarou
     * `cabecalho: "app"` e desenha a própria barra de título. `x` e `y` dizem onde no quadro do app
     * a pessoa o agarrou (`clientX`, `clientY`); `telaX` e `telaY` fixam a referência de tela para
     * o resto do gesto (`screenX`, `screenY`). O app captura o ponteiro e conta o gesto inteiro:
     * este começo, cada ponto por `arrastarPara`, e o fim por `terminarArraste`. Uma janela
     * maximizada ignora o pedido, como ignora o cabeçalho padrão.
     */
    function arrastar(x: number, y: number, telaX: number, telaY: number): void;
    /**
     * Um ponto do arraste em curso, em coordenada de tela (`screenX`, `screenY`). A coordenada é de
     * tela porque o quadro do app se move junto com a janela, e um ponto relativo a ele dependeria
     * do que o gesto acabou de mudar. Sem arraste começado, o shell ignora.
     */
    function arrastarPara(telaX: number, telaY: number): void;
    /**
     * O fim do arraste, no `pointerup` ou `pointercancel` do app. Sem ele a janela continua
     * seguindo o ponteiro depois que a pessoa solta o botão.
     */
    function terminarArraste(): void;
    /**
     * O duplo-clique da barra de título de quem tem `cabecalho: "app"`: maximiza a janela normal e
     * restaura a maximizada.
     */
    function alternarMaximizado(): void;
    /**
     * O menu de contexto do cabeçalho (mover, maximizar, fechar, o log do backend), aberto no ponto
     * `x`, `y` do quadro do app. O shell traduz o ponto para a tela dele.
     */
    function menuDoCabecalho(x: number, y: number): void;
    /**
     * A lista de abas de um app com `richChrome`, que o shell desenha na barra de título. O app a
     * manda inteira a cada mudança; o shell responde aos cliques pelos eventos `ativarAba`,
     * `fecharAba` e `novaAba`. Só texto atravessa: o shell monta cada aba com o `title` que
     * recebeu. Uma aba com `sessionName` volta na sessão seguinte pelo evento `restaurarAbas`. Sem
     * `richChrome` no manifesto, o shell ignora a lista.
     */
    function abas(abas: { id: string, title?: string, sessionName?: string }[], abaAtiva?: string | null): void;

    /** Os eventos deste espaço, e o que cada um entrega ao `cb` de `ao`. */
    interface Eventos {
      /**
       * As abas que a sessão anterior deixou salvas, mandadas uma vez, no load do iframe de um app
       * com `richChrome`. Chega mesmo sem nada salvo (`abas: null`), para o app nunca decidir
       * sozinho se cria uma aba inicial.
       */
      restaurarAbas: { abas: { sessionName: string }[] | null; sessaoAtiva: string | null };
      /** A pessoa clicou numa aba da barra de título. */
      ativarAba: { abaId: string };
      /** A pessoa clicou no fechar de uma aba, ou em "Fechar aba" no menu do cabeçalho. */
      fecharAba: { abaId: string };
      /** A pessoa clicou no `+` da barra de abas, ou em "Nova aba" no menu do cabeçalho. */
      novaAba: Record<string, never>;
      /**
       * A pessoa pediu para fechar a janela de um app que ligou `perguntarAoFechar`. A janela
       * continua aberta até o app chamar `fechar()`.
       */
      fechamentoPedido: Record<string, never>;
      /**
       * A janela foi maximizada, restaurada ou encaixada numa zona da tela, por qualquer caminho: o
       * botão, o duplo-clique, o menu do cabeçalho, a barra de tarefas ou o arraste até a borda.
       */
      estado: { maximizada: boolean; encaixe: string | null };
    }
    /** Assina um evento deste espaço e devolve a função que cancela a assinatura. */
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * Ler e escrever com o consentimento do usuário, escolher, vigiar, abrir, abrir com, arrastar, e
   * a área de transferência de arquivos.
   */
  namespace arquivos {
    /** As entradas de uma pasta concedida: `{ path, items }`, com nome, tipo e tamanho de cada item. */
    function listar(caminho: string): Promise<{ path: string, items: { name: string, type: 'file' | 'directory', size: number, mtime: number, link?: true, broken?: true }[] }>;
    /**
     * O que um caminho é: tamanho, data de modificação, `isFile`, `isDirectory` e o tipo MIME. Um
     * caminho que não existe responde 404, e o app que sonda antes de criar lê isso como resposta.
     */
    function consultar(caminho: string): Promise<{ path: string, size: number, mtime: number, isFile: boolean, isDirectory: boolean, mime: string | null, realpath: string, writable: boolean }>;
    /** O conteúdo de um arquivo, como texto. */
    function ler(caminho: string): Promise<string>;
    /**
     * O conteúdo de um arquivo, em bytes. No fio ele viaja em base64, porque um `ArrayBuffer` não
     * atravessa o `postMessage` entre os dois documentos sem cópia; o SDK o devolve como
     * `Uint8Array`.
     */
    function lerBytes(caminho: string): Promise<Uint8Array>;
    /**
     * Grava texto num arquivo, criando ou substituindo. Com `seNovo`, só cria: um arquivo que já
     * existe fica como está, e a promessa falha com 409.
     */
    function escrever(caminho: string, conteudo: string, seNovo?: boolean): Promise<{ ok: true }>;
    /**
     * Grava bytes num arquivo, criando ou substituindo. É a rota de um binário: um PNG passado por
     * `escrever` sairia corrompido sem aviso, porque aquela rota é de texto. O SDK codifica os
     * bytes em base64 para o fio; uma string já é base64 e passa como veio.
     */
    function escreverBytes(caminho: string, bytes: Uint8Array | ArrayBuffer | string): Promise<{ ok: true }>;
    /** Cria uma pasta. */
    function criarPasta(caminho: string): Promise<{ ok: true }>;
    /**
     * Apaga de vez um arquivo ou uma pasta com o conteúdo dela. A lixeira fica de fora; quem quer o
     * caminho com desfazer usa o gerenciador de arquivos.
     */
    function apagar(caminho: string): Promise<{ ok: true }>;
    /**
     * Se um caminho existe: `{ exists }`. Só o 404 do servidor vira `false`; permissão negada e
     * servidor fora lançam, porque "não pude perguntar" e "não existe" pedem do app ações opostas.
     */
    function existe(caminho: string): Promise<{ exists: boolean }>;
    /**
     * Renomeia, e é também o mover, como o `mv`. Origem e destino precisam estar concedidos. Um
     * destino que já existe falha; `overwrite` substitui, e precisa ser dito, porque perder um
     * arquivo em silêncio não tem desfazer.
     */
    function renomear(origem: string, destino: string, politica?: 'fail' | 'overwrite'): Promise<{ ok: true }>;
    /**
     * Copia. Origem e destino precisam estar concedidos, e um destino que já existe segue a
     * política de `renomear`.
     */
    function copiar(origem: string, destino: string, politica?: 'fail' | 'overwrite'): Promise<{ ok: true }>;
    /**
     * Assina as mudanças numa pasta, venham de onde vierem: outro editor, o terminal, um upload
     * pelo gerenciador de arquivos. Um arquivo pedido vigia a pasta dele, e as subpastas ficam de
     * fora: quem mostra uma árvore vigia cada pasta que mostra. A resposta confirma a assinatura;
     * cada mudança chega depois pelo evento `arquivoMudou`, com o `vigia` que o app escolheu e a
     * pasta que mudou. Uma janela vigia até 16 pastas, e as assinaturas morrem com ela.
     */
    function vigiar(caminho: string, vigia: string): Promise<{ ok: true, watchId: string }>;
    /**
     * Encerra uma assinatura de `vigiar`. A janela vigia até 16 pastas, e encerrar a que deixou de
     * servir é o que mantém as outras cabendo.
     */
    function pararDeVigiar(vigia: string): Promise<{ ok: true }>;
    /**
     * Abre o seletor de arquivo do sistema e responde com o caminho escolhido, ou `null` se o
     * usuário cancelou. O `filtro` é uma lista de grupos no estilo do Qt:
     * `Imagens (*.png *.jpg);;Tudo (*)`. Escolher é consentir: o caminho passa a estar concedido a
     * este app, e a concessão sobrevive à janela e à sessão.
     */
    function escolherArquivo(titulo?: string, filtro?: string, pasta?: string, nome?: string): Promise<string | null>;
    /**
     * O seletor de `escolherArquivo`, em que a pessoa marca um ou mais arquivos da mesma pasta
     * (Ctrl e Shift com o clique), e a resposta é a lista dos caminhos escolhidos, ou `null` se ela
     * cancelou. Cada caminho passa a estar concedido a este app. É o seletor de quem anexa vários
     * arquivos de uma vez.
     */
    function escolherArquivos(titulo?: string, filtro?: string, pasta?: string): Promise<string[] | null>;
    /**
     * Abre o seletor de "salvar como", com `nome` sugerido, e responde com o caminho onde gravar,
     * ou `null` se o usuário cancelou. O caminho escolhido fica concedido a este app.
     */
    function escolherDestino(titulo?: string, filtro?: string, pasta?: string, nome?: string): Promise<string | null>;
    /**
     * Abre o seletor de pasta e responde com o caminho escolhido, ou `null` se o usuário cancelou.
     * A pasta inteira fica concedida a este app, e é assim que um app trabalha numa árvore sem
     * pedir arquivo a arquivo.
     */
    function escolherPasta(titulo?: string, pasta?: string): Promise<string | null>;
    /**
     * Os arquivos que a pessoa abriu ou salvou por último com este app, do mais novo ao mais
     * antigo: `{ itens }`, cada um com `caminho`, `nome`, `tamanho`, `modificado` (em segundos),
     * `em` (o instante do uso, em ms) e `acao` (`aberto` ou `salvo`). Entram o arquivo que ela
     * escolheu num seletor deste app e o que o ambiente abriu nele. `limite` vai até 200, e o
     * padrão é 20. A lista vem vazia quando ela desligou os recentes em Configurações, e um arquivo
     * que não existe mais não aparece. Um recente é um caminho: `permissoes(caminho)` diz se o app
     * ainda o abre sem seletor.
     */
    function recentes(limite?: number): Promise<{ itens: { caminho: string, nome: string, tamanho: number, modificado: number, em: number, acao: 'aberto' | 'salvo' }[] }>;
    /**
     * Põe um arquivo nos recentes deste app, ou o leva ao alto da lista: `acao` é `aberto` (o
     * padrão) ou `salvo`. Serve ao arquivo que o app abre sem o seletor: um recente clicado na tela
     * inicial dele, um arquivo solto na janela, o que a sessão restaurou. O seletor e o "Abrir com"
     * do ambiente já anotam sozinhos. Responde `{ registrado }`, que é `false` quando a pessoa
     * desligou os recentes, numa pasta de rede e num caminho com trecho escondido.
     */
    function lembrarRecente(caminho: string, acao?: string): Promise<{ registrado: boolean }>;
    /**
     * Tira arquivos dos recentes deste app: os de `caminhos`, ou todos quando a lista não vem.
     * Responde `{ esquecidos }`. Os arquivos continuam no disco, e o que outro app ou o ambiente
     * abriu continua nos recentes deles.
     */
    function esquecerRecentes(caminhos?: string[]): Promise<{ esquecidos: number }>;
    /**
     * Com `caminho`, se este app pode tocá-lo: `true` ou `false`. Sem, a lista dos caminhos
     * concedidos a ele, com que o app refaz um handle sem abrir seletor. Quem decide é o shell; o
     * espelho que o SDK mantém serve só ao que precisa responder sem esperar.
     */
    function permissoes(caminho?: string): Promise<boolean | string[] | null>;
    /**
     * O que está na área de transferência de arquivos do ambiente: `{ action, paths }`, ou `null`.
     * É a área do gerenciador de arquivos, que nenhuma API do navegador alcança; texto e imagem vão
     * por `navigator.clipboard`, direto no app.
     */
    function areaDeTransferencia(): Promise<{ action: 'copy' | 'cut', paths: string[] } | null>;
    /**
     * Põe caminhos na área de transferência de arquivos, como se o usuário os tivesse copiado no
     * gerenciador, e responde com quantos entraram. Sempre copiar: recortar moveria um arquivo do
     * usuário na próxima colagem a partir de uma mensagem de iframe, e fica com o gerenciador, onde
     * a pessoa vê o que faz.
     */
    function copiarParaAreaDeTransferencia(caminhos: string[]): Promise<number | false>;
    /**
     * Abre um arquivo no visualizador do ambiente que a extensão pede: PDF, vídeo, editor de texto,
     * planilha. O app manda o caminho e não precisa saber em que servidor está. `pagina` abre um
     * PDF nela, no Navegador do ambiente ou no app que abre PDF, que a recebe no evento `abertura`.
     */
    function abrir(caminho: string, pagina?: number): void;
    /** Abre uma pasta no gerenciador de arquivos. */
    function abrirPasta(caminho: string): void;
    /**
     * Mostra ao usuário os aplicativos que abrem o arquivo, a mesma lista do menu de contexto do
     * gerenciador, e abre no escolhido. Responde com o nome do aplicativo, ou `null` se o usuário
     * cancelou. Sem X11 a lista tem só vssh-apps.
     */
    function abrirCom(caminho: string): Promise<string | null>;
    /**
     * Abre um link no navegador do ambiente, que resolve a rede a partir do servidor Linux: um
     * `http://localhost:3000` chega ao loopback do servidor, e numa aba de fora chegaria à máquina
     * de quem lê. Só `http` e `https`. Um link cujo host outro app declarou em `opens.urls` vai
     * para esse app; `destino: 'navegador'` pede o navegador mesmo assim.
     */
    function abrirLink(url: string, destino?: 'navegador'): Promise<null>;
    /**
     * Avisa que um arraste de arquivos começou dentro do app, com os caminhos absolutos que ele
     * carrega. É o que acende os alvos de soltura do ambiente (a área de trabalho, o gerenciador, a
     * lixeira), que leem um estado do documento do shell que um gesto nascido no iframe não
     * escreve. O SDK o manda de dentro do `dragstart`.
     */
    function arrastar(caminhos: string[]): void;
    /**
     * Avisa que o arraste acabou, e apaga o estado. O `dragend` não atravessa documentos, então sem
     * este aviso os alvos do ambiente ficariam acesos para um gesto que já terminou. O SDK o manda
     * sozinho, no `dragend` do app.
     */
    function terminarArraste(): void;

    /** Os eventos deste espaço, e o que cada um entrega ao `cb` de `ao`. */
    interface Eventos {
      /**
       * A lista completa do que este app pode tocar. Chega no load da janela e a cada mudança (uma
       * escolha num seletor, uma revogação no menu da janela), e substitui a anterior: o shell é a
       * fonte, e uma revogação lá apaga aqui.
       */
      permissoesMudaram: { caminhos: string[] };
      /**
       * Algo mudou sob um caminho vigiado. `encerrado` é o shell dizendo que a assinatura acabou de
       * vez, porque a conexão com o servidor desistiu de reconectar; avisar é melhor que seguir
       * calado fingindo que vigia.
       */
      arquivoMudou: { vigia: string; caminho: string | null; encerrado?: boolean };
      /**
       * A área de transferência de arquivos mudou, por qualquer janela: o usuário copiou no
       * gerenciador e voltou para o app. Sem o evento, o app só descobriria perguntando em laço.
       */
      areaDeTransferenciaMudou: { conteudo: { action: 'copy' | 'cut', paths: string[] } | null };
    }
    /** Assina um evento deste espaço e devolve a função que cancela a assinatura. */
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /** Notificação, aviso efêmero, atividade em curso e bandeja, para um app com janela aberta. */
  namespace avisos {
    /**
     * Um fato que aconteceu, gravado no histórico do sino e anunciado num aviso: um caminho, um
     * erro que a pessoa vai querer reencontrar. `nivel` é o tom (cor e ícone); `prioridade` é
     * quanto interromper: `baixa` só marca o sino, `normal` mostra o aviso por alguns segundos,
     * `alta` o deixa na tela até a pessoa responder. Um app não abre modal, e `critica` vira
     * `alta`. A mesma `chave` substitui a notificação anterior no lugar de empilhar. O clique numa
     * das `acoes` volta pelo evento `acaoDeNotificacao`. `abrir` é onde o clique na notificação
     * leva, um caminho dentro do app (`?documento=x`), que chega pelo evento `abertura` quando a
     * janela já está aberta. `figura` é o que aparece à esquerda do título: o ícone do arquivo de
     * que se fala (`arquivo`, com o caminho no servidor) ou uma imagem de dentro do pacote do app
     * (`icone`, com o caminho relativo a ele). O ícone e o nome do app vêm do manifesto. A resposta
     * é o id da notificação.
     */
    function notificar(mensagem: string, titulo?: string, nivel?: 'info' | 'success' | 'warning' | 'error', prioridade?: 'baixa' | 'normal' | 'alta', chave?: string, acoes?: { id: string, label: string }[], abrir?: string, figura?: { tipo: 'arquivo' | 'icone', caminho: string }): Promise<string | null>;
    /**
     * A frase que se lê e se esquece ("copiado", "salvo"): some sozinha depois de `duracao`
     * milissegundos (4000 por padrão) e não entra no histórico. A mesma `chave` reescreve o aviso
     * que está na tela e recomeça o relógio dele.
     */
    function avisar(mensagem: string, titulo?: string, nivel?: 'info' | 'success' | 'warning' | 'error', duracao?: number, chave?: string): Promise<null>;
    /**
     * Uma condição que é verdade agora, na bandeja e no painel de atividades: um progresso, algo
     * tocando. `item` leva `titulo`, `texto`, `formato` (`simples`, `progresso` ou `midia`),
     * `progresso` (`{ feito, total }`, com `unidade: 'bytes'` para o painel mostrar tamanhos, vazão
     * e o tempo que falta, ou `{ indeterminado: true }`) e `acoes`; a mesma `chave` atualiza no
     * lugar, então relatar progresso não empilha linhas. O clique numa ação volta pelo evento
     * `acaoDeAtividade`. A resposta é a chave completa, `app:<id>:<chave>`, que é a que o ambiente
     * usa. Sem `item`, o mesmo fio encerra a atividade, como `encerrarAtividade`.
     */
    function atividade(chave: string, item: object): Promise<string | null>;
    /**
     * Encerra uma atividade. Sem `registrar` ela some sem deixar rastro, que é o certo para uma
     * indisponibilidade resolvida; com `registrar` (`titulo`, `texto`, `level`) o fim vira uma
     * notificação no histórico, como "550 arquivos copiados". A resposta é a chave completa.
     */
    function encerrarAtividade(chave: string, registrar?: object): Promise<string | null>;
    /**
     * O ícone do app ao lado do relógio. `item` leva `icon` (nome de ícone do ambiente ou caminho
     * dentro do pacote), `tooltip`, `badge` (`{ count }`, `{ dot: true }` ou `{ text }`) e `menu`
     * (itens com `id` e `label`). É um item por app, e chamar de novo troca o conteúdo sem o ícone
     * mudar de lugar. O clique e a escolha no menu voltam pelo evento `acaoNaBandeja`. A resposta é
     * `true`.
     */
    function bandeja(item: object): Promise<boolean>;
    /** Tira o ícone do app da bandeja. A resposta diz se havia um. */
    function tirarDaBandeja(): Promise<boolean>;

    /** Os eventos deste espaço, e o que cada um entrega ao `cb` de `ao`. */
    interface Eventos {
      /**
       * A pessoa clicou numa ação de uma notificação deste app. Chega à janela do app que teve foco
       * por último, e a ela só.
       */
      acaoDeNotificacao: { notificacaoId: string; acaoId: string };
      /**
       * A pessoa clicou numa ação de uma atividade declarada por esta janela. `chave` é a que o app
       * escolheu, sem o prefixo do ambiente.
       */
      acaoDeAtividade: { chave: string; acaoId: string };
      /**
       * A pessoa clicou no ícone da bandeja (`click`) ou escolheu um item do menu dele (`menu`, com
       * o `menuId` do item). O shell não interpreta o id; quem sabe o que ele significa é o app.
       */
      acaoNaBandeja: { evento: 'click' | 'menu'; menuId?: string };
    }
    /** Assina um evento deste espaço e devolve a função que cancela a assinatura. */
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * Os diálogos do sistema e o menu de contexto, desenhados pelo shell com os dados que o app
   * manda.
   */
  namespace dialogos {
    /** Uma caixa de informação com um botão OK. A resposta chega quando a pessoa fecha a caixa. */
    function mostrar(mensagem: string, titulo?: string): Promise<void>;
    /** A mesma caixa de `mostrar`, com o tom de erro. */
    function erro(mensagem: string, titulo?: string): Promise<void>;
    /**
     * Uma pergunta com dois botões, Cancelar e o que confirma, que diz o verbo em `sim` ("Excluir",
     * "Publicar"; "OK" quando não vem). Com `perigo`, o botão que confirma tem a cor de destruir e
     * o foco abre no Cancelar. A caixa mostra o ícone e o nome do app em cima. A resposta é `true`
     * só quando a pessoa confirmou; fechar a caixa vale como cancelar.
     */
    function confirmar(mensagem: string, titulo?: string, sim?: string, perigo?: boolean): Promise<boolean>;
    /**
     * Uma pergunta com de duas a quatro respostas, uma por botão, na ordem dada. A resposta é o
     * `id` da escolhida, ou `null` quando a pessoa fechou a caixa sem escolher. É a pergunta de
     * "Salvar", "Não salvar" e "Cancelar", em que fechar a caixa não pode valer como nenhuma das
     * duas primeiras.
     */
    function escolher(mensagem: string, opcoes: { id: string, rotulo: string, principal?: boolean }[], titulo?: string): Promise<string | null>;
    /**
     * Um campo de texto de uma linha. A resposta é o que a pessoa escreveu, ou `null` quando ela
     * cancelou.
     */
    function perguntar(mensagem: string, valor?: string, titulo?: string): Promise<string | null>;
    /**
     * Um campo de senha, com o texto escondido. A resposta é o valor digitado, ou `null` quando a
     * pessoa cancelou. O valor chega ao app; para uma credencial que o app não deve ver, o caminho
     * é `segredos.pedir`.
     */
    function senha(mensagem: string, titulo?: string): Promise<string | null>;
    /**
     * O menu de contexto do ambiente, montado com os itens que o app descreve: `label`, `icon`,
     * `id`, `danger`, `checked`, `disabled`, `separator`, `header` e um nível de `submenu`. `icon`
     * é o nome de um ícone do Tuff (`sigma`, `table`). `x` e `y` são do viewport do app, e o shell
     * soma a posição da janela. A resposta é o `id` do item escolhido (o `label`, quando o item não
     * tem id), e `null` quando a pessoa fechou sem escolher. `ortografia` põe na frente as
     * sugestões do corretor para a palavra errada do clique, e quem o passa é
     * `vssh.dialogos.menuDoEvento`, do runtime: ele só vale num `contextmenu` que o app deixou sem
     * cancelar, e o runtime sabe quando o ambiente o atende. A escolha de uma sugestão troca a
     * palavra no campo e responde `null`.
     */
    function menuDeContexto(x: number, y: number, itens: object[], ortografia?: boolean): Promise<string | null>;

    /** Os eventos deste espaço, e o que cada um entrega ao `cb` de `ao`. */
    interface Eventos {
      /**
       * Se o menu de contexto deste ambiente traz a correção ortográfica de um campo editável.
       * Chega no load da janela, e só no cliente de desktop. O SDK já o usa em
       * `vssh.dialogos.menuDoEvento`, que deixa o `contextmenu` passar quando ele é `true`.
       */
      ortografia: { noMenu: boolean };
    }
    /** Assina um evento deste espaço e devolve a função que cancela a assinatura. */
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * O cofre: o app pede uma credencial pelo nome, o shell mostra o campo e grava, e o valor nunca
   * passa pelo app. A pessoa confere, troca e apaga o que guardou no Chaveiro, a janela do ambiente
   * que lista as credenciais de todo app.
   */
  namespace segredos {
    /** Os nomes guardados para este app, em `names`. Só os nomes: o cofre não devolve valor. */
    function listar(): Promise<{ names: string[] } | null>;
    /**
     * Pede à pessoa uma credencial pelo nome (maiúsculas, dígitos e sublinhado, até 64 caracteres).
     * O shell mostra um campo de senha com a `descricao`, grava no servidor e responde
     * `{ names, requerReinicio: true }`; o valor não passa pelo app. O ambiente de um processo é
     * fixado no start, e `requerReinicio` é o app saber que precisa reiniciar para enxergar o
     * segredo. Cancelar responde `{ names: null, cancelado: true }`.
     */
    function pedir(nome: string, titulo?: string, descricao?: string): Promise<{ names: string[] | null, cancelado?: true, requerReinicio?: true } | null>;
    /**
     * Apaga uma credencial pelo nome. A resposta é `{ names, requerReinicio: true }`, com a lista
     * que sobrou.
     */
    function apagar(nome: string): Promise<{ names: string[], requerReinicio: true } | null>;

    /** Este espaço não declara eventos: `ao` não aceita nome nenhum. */
    interface Eventos {}
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * As salas de edição: várias pessoas no mesmo documento Yjs, com o portal de relé. Toda sala é de
   * um app, e daqui o app só alcança as dele. Quem conecta o documento é
   * `vssh.salas.entrar(id, { Y, awarenessProtocol })`, o provedor do SDK, que pede um `bilhete` a
   * cada conexão; os verbos abaixo são a lista, a criação, quem entra, os avisos e o bilhete.
   */
  namespace salas {
    /**
     * As salas deste app em que a pessoa está, as dela e as que dividiram com ela, em `salas`, das
     * mais recentes às mais antigas. Cada uma traz `id`, `titulo`, `papel` (`dona`, `editar`,
     * `comentar` ou `ver`), `criadaEm` e `atualizadaEm`.
     */
    function listar(): Promise<{ salas: { id: string, app: string, titulo: string, dona: string | number, papel: string, criadaEm: string, atualizadaEm: string }[] }>;
    /**
     * Cria uma sala deste app, com a pessoa como dona, e responde a sala. Sem `titulo`, ela se
     * chama "Sem título".
     */
    function criar(titulo?: string): Promise<{ id: string, app: string, titulo: string, dona: string | number, papel: string, criadaEm: string, atualizadaEm: string }>;
    /**
     * A sala e quem está nela, em `{ sala, pessoas, grupos, canais, papeis, autoria, historico }`:
     * as pessoas com `usuario`, `nome`, `login`, `iniciais` e `papel`, a dona primeiro, e os grupos
     * com `grupo` e `papel`. `canais`, `papeis` (cada um com `id`, `rotulo` e `escreve`), `autoria`
     * e `historico` são a tabela da sala: a que o manifesto do app declara em `recursos.salas`, ou
     * a do portal. A sala de outro app, ou uma em que a pessoa não está, responde o erro de sala
     * não encontrada.
     */
    function ler(id: string): Promise<{ sala: { id: string, app: string, titulo: string, dona: string | number, papel: string, criadaEm: string, atualizadaEm: string }, pessoas: { usuario: string, nome: string, login: string, iniciais: string, papel: string }[], grupos: { grupo: string, papel: string }[], canais: string[], papeis: { id: string, rotulo: { pt: string, en?: string, es?: string }, escreve: string[] }[], autoria: string[], historico: string[] }>;
    /** Troca o título da sala e responde a sala. Só a dona renomeia. */
    function renomear(id: string, titulo: string): Promise<{ id: string, app: string, titulo: string, dona: string | number, papel: string, criadaEm: string, atualizadaEm: string }>;
    /**
     * Apaga a sala, o documento e os anexos. Só a dona apaga, e quem estava conectado recebe o
     * fechamento 4410.
     */
    function apagar(id: string): Promise<{ apagada: true }>;
    /**
     * Dá a uma pessoa (o `usuario` de `vssh.pessoas.buscar`) um papel na sala (um dos `papeis` que
     * `ler` responde), ou muda o papel dela, e responde a pessoa. Quem não estava na sala recebe o
     * convite no sino. Só a dona dá acesso.
     */
    function darAcesso(id: string, usuario: string, papel: string): Promise<{ usuario: string, nome: string, login: string, iniciais: string, papel: string }>;
    /**
     * Tira uma pessoa da sala, e as conexões dela fecham com 4403, a não ser que ela continue num
     * grupo da sala. A dona tira qualquer pessoa, e cada pessoa tira a si mesma (o `usuario` de
     * `vssh.pessoas.eu`). Responde `{ tirado: true }`.
     */
    function tirarAcesso(id: string, usuario: string): Promise<{ tirado: true }>;
    /**
     * Dá a um grupo do OIDC um papel na sala: quem está no grupo entra com ele, e quem tem outro
     * caminho até a sala fica com o papel mais forte. Só a dona, e só com um grupo de que ela faz
     * parte. Quem está no grupo recebe o convite. Responde `{ grupo, papel, pessoas }`, com quantas
     * pessoas o grupo tem.
     */
    function darAcessoAoGrupo(id: string, grupo: string, papel: string): Promise<{ grupo: string, papel: string, pessoas: number }>;
    /**
     * Tira o grupo da sala; quem ficou sem caminho até ela sai com 4403. Só a dona. Responde
     * `{ tirado: true }`.
     */
    function tirarAcessoDoGrupo(id: string, grupo: string): Promise<{ tirado: true }>;
    /**
     * Avisa de 1 a 20 pessoas da sala de uma menção, de uma resposta ou de um comentário atribuído
     * a elas (`atribuicao`). `ancora` é o id do comentário (letras, dígitos, `_` e `-`, até 64), e
     * o aviso abre o app em `?sala=<id>&comentario=<ancora>`. O texto é do portal, e a mesma âncora
     * não avisa a mesma pessoa duas vezes. Só quem escreve comentários na sala avisa, e só quem
     * está nela recebe. Responde `{ avisados }`.
     */
    function avisar(id: string, tipo: 'mencao' | 'resposta' | 'atribuicao', para: string[], ancora: string): Promise<{ avisados: number }>;
    /**
     * Quem escreveu cada chave dos mapas de topo de um canal que o manifesto põe em
     * `recursos.salas.autoria`, da escrita mais nova para a mais antiga:
     * `{ canal, escritas, completa }`, cada escrita com `raiz` (o nome do mapa), `chave`, `em` e
     * `pessoa`. O portal guarda até a sala ser apagada e responde até 1000 escritas;
     * `completa: false` diz que há mais antigas. Um canal sem autoria responde o erro
     * `sem_autoria`.
     */
    function autoria(id: string, canal: string): Promise<{ canal: string, escritas: { raiz: string, chave: string, em: string, pessoa: { usuario: string, nome: string, login: string, iniciais: string } }[], completa: boolean }>;
    /**
     * De quem é cada `clientID` do Yjs que escreveu num canal que guarda histórico
     * (`recursos.salas.historico`, ou o `documento` da tabela do portal):
     * `{ canal, clientes, exclusoes, reenvios }`. Cada cliente tem `cliente`, `forte` (a pessoa o
     * publicou na presença) e `pessoa`; cada exclusão, `ds` (um snapshot do Yjs em base64, com o
     * que a pessoa apagou: `Y.decodeSnapshot(...).ds`) e `pessoa`; cada reenvio, `cliente`, `de`,
     * `ate`, `em` e `pessoa`, um trecho daquele cliente que chegou pela conexão de outra pessoa.
     * Quem diz é o portal, que sabe qual pessoa está em cada conexão, e o canal com histórico
     * guarda o texto apagado: com os dois, o app desenha uma versão antiga com o nome de quem
     * inseriu e de quem apagou cada trecho. Um canal sem histórico responde o erro `sem_historico`.
     */
    function historico(id: string, canal: string): Promise<{ canal: string, clientes: { cliente: number, forte: boolean, pessoa: { usuario: string, nome: string, login: string, iniciais: string } }[], exclusoes: { ds: string, pessoa: { usuario: string, nome: string, login: string, iniciais: string } }[], reenvios: { cliente: number, de: number, ate: number, em: string, pessoa: { usuario: string, nome: string, login: string, iniciais: string } }[] }>;
    /**
     * O bilhete que abre o WebSocket da sala por 60 s:
     * `{ bilhete, validoAte, usuario, papel, caminho, canais, escreve, anexos }`, com `escreve` os
     * canais em que o papel escreve. O endereço é `caminho + "/" + canal + "?bilhete=" + bilhete`,
     * na origem do app. Sem acesso à sala (ela foi apagada, a pessoa saiu dela, ou é de outro app),
     * a resposta é `{ bilhete: null }`. `vssh.salas.entrar` pede um bilhete novo a cada conexão; um
     * app com provedor próprio do y-websocket o usa direto.
     */
    function bilhete(id: string): Promise<{ bilhete: string, validoAte: string, usuario: string, papel: string, caminho: string, canais: string[], escreve: string[], anexos: boolean } | { bilhete: null }>;

    /** Os eventos deste espaço, e o que cada um entrega ao `cb` de `ao`. */
    interface Eventos {
      /**
       * A lista de salas deste app mudou para a pessoa: um convite chegou, ela saiu ou foi tirada
       * de uma sala, uma sala trocou de nome ou foi apagada. O evento não traz a lista; quem a
       * mostra chama `listar` de novo. Chega a todas as janelas do app.
       */
      mudaram: Record<string, never>;
    }
    /** Assina um evento deste espaço e devolve a função que cancela a assinatura. */
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * Um app usando outro. Quem oferece declara a capacidade em `provides` e o prefixo das rotas dela
   * em `capacidades`; quem usa a declara em `requires`, quando não funciona sem ela, ou em `usa`,
   * quando funciona. O shell faz o pedido como a mesma pessoa, depois de ela permitir, e o backend
   * que responde recebe `X-Vssh-Chamador` com o id de quem chamou.
   */
  namespace apps {
    /**
     * Os apps deste ambiente que oferecem `capacidade` (`nome/vN`), em `apps`, cada um
     * `{ id, nome, icone, rotulo }`, na ordem dos ids: `icone` é o endereço do ícone no portal, e
     * `rotulo` o que o manifesto dele declara para a capacidade, ou `null`. Nenhum app sobe e a
     * pessoa não responde nada. Sem quem ofereça, `apps` vem vazia. Uma capacidade que este app não
     * declara em `requires` nem em `usa` responde erro. Para `mcp/v1`, `apps` traz os que têm
     * ferramentas para um agente, com a descrição delas em `rotulo`.
     */
    function listar(capacidade: string): Promise<{ apps: { id: string, nome: string, icone: string | null, rotulo: string | null }[] }>;
    /**
     * Faz um pedido HTTP ao app que oferece `capacidade` (`nome/vN`), em `caminho`, relativo ao
     * prefixo que ele declarou, com a consulta junto (`buscar?q=silva`). Na primeira vez que este
     * app usa aquele, a pessoa responde se pode, e a resposta vale até ela a revogar em
     * Configurações. Um app parado sobe antes do pedido. `opcoes` leva `metodo` (GET por padrão;
     * POST, PUT, PATCH, DELETE), `corpo` (um objeto vai como JSON), `tipo`, o Content-Type de um
     * corpo em texto, e `app`, o id de um dos apps que `listar` devolveu; sem `app`, o pedido vai
     * ao primeiro. Responde `{ status, tipo, corpo }`: `corpo` é o JSON lido quando a resposta é
     * JSON, e o texto nos outros casos. Um caminho que sai do prefixo, uma capacidade que o app não
     * declara em `requires` nem em `usa`, um `app` que não a oferece e a recusa da pessoa respondem
     * erro, sem pedido nenhum. Na abertura de uma conversa de `agentes/v1`, `ferramentasDe` leva
     * até quatro ids de apps cujo servidor MCP (`contributes.mcp`) o agente também recebe: este app
     * declara `mcp/v1` em `usa`, a pessoa responde uma vez por app, e o `ferramentas_de` da
     * resposta traz os que ela permitiu.
     */
    function pedir(capacidade: string, caminho: string, opcoes?: { metodo?: string, corpo?: unknown, tipo?: string, app?: string, ferramentasDe?: string[] }): Promise<{ status: number, tipo: string, corpo: any }>;
    /**
     * O endereço de uma página do app que oferece `capacidade`, em `caminho` sob o prefixo dele,
     * para este app mostrar como painel num `<iframe>` dentro da própria janela. Responde
     * `{ url, origem }`: `url` vai no `src` do quadro, e `origem` é a da página, que o app confere
     * em cada mensagem dela (`e.origin`, com `e.source` igual ao `contentWindow` do quadro). Os
     * portões são os de `pedir`: a capacidade declarada, o caminho sob o prefixo e a resposta da
     * pessoa, que vale para os dois verbos. Um app parado sobe antes da resposta. A página do
     * painel fica fora do ambiente: o SDK dela não fala com o shell, `vssh.painel` traz a origem de
     * quem a mostra, e ela conversa com esse app por `postMessage`, no contrato da capacidade.
     */
    function quadro(capacidade: string, caminho: string, opcoes?: { app?: string }): Promise<{ url: string, origem: string }>;

    /** Este espaço não declara eventos: `ao` não aceita nome nenhum. */
    interface Eventos {}
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * As pessoas do ambiente, para compartilhar uma sala. Cada pessoa é
   * `{ usuario, nome, login, iniciais }`, e o `usuario` é o que os verbos de `vssh.salas` recebem.
   * O e-mail de ninguém sai daqui.
   */
  namespace pessoas {
    /**
     * A pessoa que usa o app: `{ usuario, nome, login, iniciais, grupos }`, com os grupos do OIDC
     * que o último login dela trouxe.
     */
    function eu(): Promise<{ usuario: string, nome: string, login: string, iniciais: string, grupos: string[] }>;
    /**
     * Até 20 pessoas cujo nome ou login contém cada palavra de `texto`, sem olhar acento, em
     * `pessoas`, e os grupos da própria pessoa que casam com `texto`, em `grupos`, cada um
     * `{ grupo, pessoas }`.
     */
    function buscar(texto: string): Promise<{ pessoas: { usuario: string, nome: string, login: string, iniciais: string }[], grupos: { grupo: string, pessoas: number }[] }>;
    /**
     * A pessoa dona de cada uma de até 200 `contas` do sistema no servidor do app, pela conta com
     * que o ambiente entra nele, em `pessoas`, cada uma
     * `{ conta, usuario, nome, login, iniciais }`. Uma conta que nenhuma pessoa tem fica de fora.
     * Serve ao app que dá acesso a quem está num grupo do sistema: num servidor com nomes próprios,
     * o `login` não é a conta.
     */
    function daConta(contas: string[]): Promise<{ pessoas: { usuario: string, nome: string, login: string, iniciais: string, conta: string }[] }>;

    /** Este espaço não declara eventos: `ao` não aceita nome nenhum. */
    interface Eventos {}
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * A seção que o app traz a Configurações do ambiente (`contributes.settings`). Um app que a
   * declara opcional (`contributes.settingsOptIn`) a liga e desliga daqui, de dentro dele; a
   * escolha é por usuário e acompanha a pessoa.
   */
  namespace configuracoes {
    /**
     * Se a seção deste app aparece em Configurações, em `ligada`, e se ela é opcional, em
     * `opcional`. Um app sem `settingsOptIn` lê `ligada: true` sempre.
     */
    function ligada(): Promise<{ ligada: boolean, opcional: boolean }>;
    /**
     * Liga (`true`) ou desliga (`false`) a seção deste app em Configurações, e responde o mesmo que
     * `ligada`. Só faz efeito num app com `settingsOptIn`; nos outros a seção existe sempre, e a
     * resposta diz isso.
     */
    function ligar(ligado: boolean): Promise<{ ligada: boolean, opcional: boolean }>;
    /**
     * Abre Configurações na seção deste app. Com a seção desligada, ou antes de ela ter sido
     * carregada, abre Configurações no índice; a resposta traz em `secao` o id da seção aberta, ou
     * `null`.
     */
    function abrir(): Promise<{ secao: string | null }>;

    /** Este espaço não declara eventos: `ao` não aceita nome nenhum. */
    interface Eventos {}
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * O que o app está tocando, o transporte que ele sabe fazer e o volume que o usuário deixou para
   * ele.
   */
  namespace midia {
    /**
     * O app dizendo que tem áudio, e se está tocando. É o que o põe na lista do mixer de volume: um
     * app que toca por Web Audio não tem elemento que o shell encontre na varredura. O SDK relata
     * sozinho a mídia e o Web Audio que ele vê; um app só chama isto por conta própria quando
     * produz som por um caminho que o SDK não alcança.
     */
    function audio(temAudio: boolean, tocando: boolean): void;
    /**
     * O que este app sabe fazer de transporte além de tocar, pausar e buscar, que o shell já faz
     * sozinho: anterior e próximo dependem de uma fila, e a fila é do app. A central de mídia
     * desenha só os botões declarados, e o clique volta pelo evento `acao`.
     */
    function transporte(anterior: boolean, proximo: boolean): void;
    /**
     * O que está tocando, para a central de mídia. Sem isto o shell tira o nome da URL da fonte, e
     * uma mídia montada por MSE tem um `blob:` sem nome. `capa` é uma URL de imagem relativa ao
     * app, e só vale dentro dele. Sem título e sem capa, a decisão volta ao ambiente.
     */
    function agora(titulo: string, subtitulo?: string, capa?: string): void;

    /** Os eventos deste espaço, e o que cada um entrega ao `cb` de `ao`. */
    interface Eventos {
      /**
       * O volume que o mixer do ambiente aplica a este app, de 0 a 1, com o mudo à parte. Chega no
       * load da janela e a cada mexida no mixer. O SDK já o aplica à mídia e ao GainNode do app; um
       * app só lê isto para desenhar o próprio controle.
       */
      volume: { ganho: number; mudo: boolean };
      /** A central de mídia pedindo a faixa anterior ou a próxima ao app que declarou o transporte. */
      acao: { acao: 'anterior' | 'proximo' };
    }
    /** Assina um evento deste espaço e devolve a função que cancela a assinatura. */
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /** Imprimir pela tela do sistema: o app pede, e quem escolhe a impressora e confirma é o usuário. */
  namespace impressao {
    /**
     * Abre a tela de impressão do ambiente para um arquivo do servidor, por caminho absoluto. Quem
     * escolhe a impressora e confirma é a pessoa, com o `nome` do arquivo na tela (o do caminho,
     * por padrão). A resposta é `true` assim que a tela abre, sem esperar a impressão.
     */
    function imprimir(caminho: string, nome?: string): Promise<boolean>;

    /** Este espaço não declara eventos: `ao` não aceita nome nenhum. */
    interface Eventos {}
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * A ajuda do app na Ajuda do ambiente. O app abre um tópico dele; o resto o SDK faz sozinho
   * dentro do quadro: acha o controle que um passo aponta, avisa quando a pessoa faz o gesto do
   * Passo a passo, e diz o que é o controle clicado no modo "O que é isto?". Quem desenha o
   * holofote é o shell, sobre o retângulo que o quadro devolve.
   */
  namespace ajuda {
    /**
     * Abre a Ajuda num tópico do app, pelo id dele na pasta `contributes.ajuda` (sem o argumento, o
     * tópico de entrada), ou num tópico do ambiente com `ambiente/<id>`. A resposta é `true` quando
     * a Ajuda abre no tópico, e `false` quando o tópico não existe.
     */
    function abrir(topico?: string): Promise<boolean>;
    /**
     * O SDK chama este verbo sozinho: o retângulo, no quadro, do controle que o evento `mostrar`
     * pediu, de novo a cada rolagem, e `null` quando ele some.
     */
    function achou(pedido: number, retangulo?: { x: number, y: number, w: number, h: number } | null): void;
    /**
     * O SDK chama este verbo sozinho quando a pessoa faz no controle o gesto que o evento `gesto`
     * pediu, e o Passo a passo segue para o passo seguinte. Ele também responde assim ao evento
     * `fazer`, com `ok` falso quando o controle não está no quadro.
     */
    function feito(pedido: number, ok?: boolean): void;
    /**
     * O SDK chama este verbo sozinho quando o modo "O que é isto?" liga: o quadro passa a receber o
     * clique, que ele mesmo explica.
     */
    function ouvindo(): void;
    /**
     * O SDK chama este verbo sozinho com o controle que a pessoa clicou no modo "O que é isto?": o
     * nome que ela lê, o `data-ajuda` do primeiro ancestral que o tem, e o retângulo. O clique não
     * chega ao app.
     */
    function isto(nome: string, ajuda?: string | null, retangulo?: { x: number, y: number, w: number, h: number }): void;
    /**
     * O SDK chama este verbo sozinho quando a pessoa aperta F1 dentro do quadro, e o shell abre a
     * Ajuda da janela, como o F1 dele faz. Com `isto`, que vem do Shift+F1, o shell liga o modo "O
     * que é isto?". A tecla não chega ao navegador, e um app que trata o F1 por conta própria
     * (`preventDefault` no `keydown`) fica com ela.
     */
    function tecla(isto?: boolean): void;

    /** Os eventos deste espaço, e o que cada um entrega ao `cb` de `ao`. */
    interface Eventos {
      /**
       * O shell pede o retângulo de um controle do app, pelo seletor (como
       * `[data-ajuda="transcrever"]`) ou pelo nome que a pessoa lê. Com `alvo` nulo, o pedido
       * acaba. O SDK atende sozinho.
       */
      mostrar: { pedido: number; alvo: { seletor?: string, nome?: string } | null };
      /**
       * O shell pede o aviso do gesto de um passo no controle. Com `tipo` nulo, o pedido acaba. O
       * SDK atende sozinho.
       */
      gesto: { pedido: number; alvo: { seletor?: string, nome?: string } | null; tipo: 'click' | 'dblclick' | 'contextmenu' | 'keydown' | null; tecla?: string };
      /**
       * O "Fazer por mim" de um passo pede ao quadro o gesto no controle: o clique (o direito, o
       * duplo) ou o texto num campo. O SDK atende sozinho e responde com `feito`.
       */
      fazer: { pedido: number; alvo: { seletor?: string, nome?: string }; verbo: 'clicar' | 'digitar'; botao?: 'direito' | 'duplo'; texto?: string };
      /** O modo "O que é isto?" ligou ou desligou. O SDK atende sozinho. */
      modo: { ligado: boolean };
    }
    /** Assina um evento deste espaço e devolve a função que cancela a assinatura. */
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * O aparelho em que a pessoa usa o ambiente, na língua das classes da Aferição: o que ele faz bem
   * em cada experiência, contra um computador de referência, e a memória que o app pode usar nele.
   * O app escolhe o que fazer por isso, sem medir o aparelho sozinho.
   */
  namespace aparelho {
    /**
     * O perfil deste aparelho: `{ versao, classes, elos, memoriaParaOApp }`. `classes` traz
     * `ambiente`, `desenhar`, `ler` e `video`, cada uma `acima`, `referencia`, `abaixo`, `fora` ou
     * `nao-medido`, contra o Celeron dual-core de 4 GB de referência. `elos` traz o índice de
     * `cpu`, `layout`, `canvas2d` e `webgl2` (`{ valor, estado }`, 100 é o Celeron, maior é melhor)
     * e a `placa` (`{ familia, software, estado }`). `memoriaParaOApp` são os MB que o app pode
     * ocupar neste aparelho. Antes da primeira medida, as classes e os elos saem `nao-medido`, e o
     * evento `mudou` avisa quando a medida chega.
     */
    function perfil(): Promise<{ versao: 1, classes: Record<'ambiente' | 'desenhar' | 'ler' | 'video', 'acima' | 'referencia' | 'abaixo' | 'fora' | 'nao-medido'>, elos: Record<'cpu' | 'layout' | 'canvas2d' | 'webgl2', { valor?: number, estado: 'medido' | 'nao-medido' }> & { placa: { familia?: string, software?: boolean, estado: 'medido' | 'nao-medido' } }, memoriaParaOApp: number }>;

    /** Os eventos deste espaço, e o que cada um entrega ao `cb` de `ao`. */
    interface Eventos {
      /**
       * O perfil novo, na forma de `perfil()`, a cada medida completa do aparelho: a que o ambiente
       * faz sozinho depois de abrir e a que a pessoa pede em Configurações > Sobre.
       */
      mudou: { perfil: Record<string, unknown> };
    }
    /** Assina um evento deste espaço e devolve a função que cancela a assinatura. */
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * O que o app mede no aparelho de quem usa, entregue à equipe que cuida do VSSH, para a página
   * Desempenho do painel admin. As medidas do dia a dia (`registrar`) vão com o campo do ambiente,
   * contadas por classe do aparelho; o resultado de uma bancada (`mandarMedida`) só sai com a
   * confirmação da pessoa, num diálogo que o shell abre.
   */
  namespace desempenho {
    /**
     * Manda o resultado de uma bancada do app, como o "Medir este aparelho" dele, ao portal, junto
     * da descrição deste aparelho e da classe de cada experiência que o shell tem. O shell pergunta
     * antes, num diálogo com o nome do app, e a resposta é `{ mandado: true }`, ou
     * `{ mandado: false }` quando a pessoa não quis. A medida é um objeto de até 2000 campos, com
     * nomes de letras, números e `_`, oito níveis no máximo e o corpo inteiro abaixo de 96 KB; o
     * portal a guarda sem quem mandou.
     */
    function mandarMedida(medida: Record<string, unknown>): Promise<{ mandado: boolean }>;
    /**
     * Registra uma vez de uma medida que o manifesto declara em `desempenho.medidas`: o tempo em
     * ms, ou a fração de 0 a 1 numa medida de unidade `razao`. O shell junta as vezes com o campo
     * do ambiente e as manda ao portal a cada minuto, com a classe do aparelho e sem quem usa; o
     * portal aceita só o nome que o manifesto instalado declara. Um nome que o manifesto não
     * declara, ou um valor fora da unidade, fica no console do shell. `vssh.desempenho.medir(nome)`
     * devolve a função que encerra a medida e a registra. Os nomes que começam por `_` são da
     * plataforma: o SDK registra sozinho, de todo app, `_tecla` e `_clique` (do gesto ao quadro
     * seguinte pintado), `_tarefa` (cada tarefa de 50 ms ou mais do próprio app, sem as do shell e
     * dos outros apps na mesma thread) e `_tarefa-<origem>` (o mesmo quadro longo com a origem do
     * script mais longo dele: `quadro`, `relogio`, `evento`, `promessa`, `carga`, ou `desenho`
     * quando o quadro é quase todo layout e pintura) e `_tarefa-escondida` (a tarefa longa que
     * começou com a aba escondida).
     */
    function registrar(nome: string, valor: number): void;

    /** Este espaço não declara eventos: `ao` não aceita nome nenhum. */
    interface Eventos {}
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

  /**
   * O recurso que o sistema arbitra ao subir o app. O manifesto declara o que o app precisa em
   * `recursos.gpu.modo`; quem decide, com o que o servidor tem, é o `vssh-app-run`, e o app
   * pergunta o que recebeu sem conhecer `CUDA_VISIBLE_DEVICES` nem o inventário do servidor.
   */
  namespace gpu {
    /**
     * O que o sistema concedeu de GPU a este app, na forma que o backend lê em
     * `vssh.gpu.concedida()`: `{ concedida, dispositivos, motivo }`. `dispositivos` são os que o
     * processo do app abre, cada um com `fabricante`, `driver`, `virtual`, `video` (o caminho de
     * codificação: `nvenc`, `vaapi` ou `null`) e `renderNode`; a lista fica vazia quando nada foi
     * concedido. `motivo` é a frase do lançador quando a resposta é não
     * (`não declarada no manifesto`, `sem GPU utilizável: ...`,
     * `não consegui consultar este servidor`), e `null` quando é sim. A janela e o backend leem o
     * mesmo registro, e o gerenciador de tarefas mostra a mesma frase.
     */
    function estado(): Promise<{ concedida: boolean, dispositivos: { fabricante: string, driver: string | null, virtual: boolean, video: string | null, renderNode: string | null }[], motivo: string | null }>;

    /** Este espaço não declara eventos: `ao` não aceita nome nenhum. */
    interface Eventos {}
    function ao<E extends keyof Eventos>(evento: E, cb: (dados: Eventos[E]) => void): () => void;
  }

}

// ─── O que o runtime acrescenta, e a tabela não descreve ─────────────────────
//
// Escrito à mão no gerador, a partir de `vssh-client/sdk/runtime.js` e `sdk/fsa.js`.

declare namespace vssh {
  /**
   * `true` dentro do ambiente (o app num iframe do shell). Numa aba solta, durante o
   * desenvolvimento, cada verbo degrada para o equivalente do navegador, para um valor vazio ou
   * para uma recusa, sem lançar na carga. Numa plataforma aberta como hiperlink, que carrega o SDK
   * de `/sdk/vssh.js` do portal, ele é `false` até o shell responder ao aperto de mão.
   */
  const noAmbiente: boolean;
  /**
   * Resolve com `noAmbiente` quando ele é definitivo: na carga, para um vssh-app; depois do
   * aperto de mão com o shell, ou do prazo de cinco segundos, para um hiperlink. As chamadas feitas
   * antes disso esperam e seguem pelo caminho certo.
   */
  const pronto: Promise<boolean>;

  namespace arquivos {
    /** O tipo MIME do arraste de arquivos do ambiente: caminhos absolutos, um por linha. */
    const MIME: string;
    /** Os caminhos que este app já pode tocar, do espelho local, sem ida ao shell. */
    function concedidos(): string[];
    /**
     * A URL HTTP do conteúdo de um arquivo, para `<img src>`, `<video>`, `<embed>` ou `fetch`.
     * Síncrona, porque substitui `URL.createObjectURL(file)`. Fora do que foi concedido a URL sai
     * do mesmo jeito, com um aviso no console; quem recusa é o servidor. Numa plataforma aberta
     * como hiperlink ela lança, porque o portal não serve o arquivo a outra origem: lá, `lerBytes`.
     */
    function urlFor(caminho: string): string;
    /**
     * Acompanha as mudanças sob um caminho e devolve a função que para. Parar importa: cada
     * assinatura segura um vigia no servidor do usuário, com teto por usuário.
     */
    function acompanhar(
      caminho: string,
      aoMudar: (mudanca: { caminho: string | null; encerrado: boolean }) => void,
    ): Promise<() => void>;
    /**
     * A imagem da área de transferência do sistema como `Blob`, ou `null`. Lança com `reason`
     * (`no-user-activation`, `denied`, `empty`, `unsupported`, `failed`).
     */
    function imagemCopiada(): Promise<Blob | null>;
    /** Põe uma imagem na área de transferência do sistema. Lança com os mesmos `reason`. */
    function copiarImagem(blob: Blob): Promise<boolean>;
    /**
     * Chama `cb` quando arquivos do ambiente são soltos no app, e devolve a função que desliga.
     * O `dragover` já sai cancelado; sem isso o `drop` nunca acontece.
     */
    function aoSoltarArquivos(
      cb: (soltura: { caminhos: string[]; x: number; y: number; alvo: EventTarget | null }) => void,
      opcoes?: { alvo?: EventTarget },
    ): () => void;
    /**
     * Põe caminhos do usuário num arraste que o app inicia, de dentro do `dragstart` dele. O fim
     * do gesto é avisado ao shell daqui, no `dragend`.
     */
    function arrastarArquivos(
      dataTransfer: DataTransfer | null,
      caminhos: string | string[],
      opcoes?: { efeito?: DataTransfer['effectAllowed'] },
    ): boolean;
    /** Os handles de File System Access do que já foi concedido, sem abrir seletor. */
    function handlesConcedidos(): Promise<Array<FileSystemFileHandle | FileSystemDirectoryHandle>>;
  }

  namespace dialogos {
    /**
     * O menu do ambiente para o `contextmenu` que o app recebeu, com a correção ortográfica do
     * clique na frente quando ele cai num campo editável. Chamado de dentro do ouvinte, sem
     * `preventDefault()` antes: o auxiliar decide se cancela o evento, e só o deixa passar no
     * cliente de desktop, que entrega a palavra errada ao shell. Responde como `menuDeContexto`.
     */
    function menuDoEvento(evento: MouseEvent, itens: object[]): Promise<string | null>;
  }

  namespace desempenho {
    /**
     * Começa a medida de tempo `nome` e devolve a função que a encerra e a registra por
     * `registrar`, em ms. Chamar a função de novo não registra outra vez.
     */
    function medir(nome: string): () => void;

    /** Uma medida que uma cena da bancada declara. */
    interface MedidaDeCena {
      /** O nome na tabela do laboratório. */
      rotulo?: string;
      unidade: 'ms' | 'razao' | 'contagem';
      /** Só aparece na tabela, e o laboratório não reprova por ela. */
      informa?: boolean;
      /** A diferença, na unidade da medida, abaixo da qual uma piora não conta. */
      folga?: number;
    }
    /** Uma cena da bancada do app (`bancada/cenas.mjs`). */
    interface Cena {
      id: string;
      nome: string;
      medidas: Record<string, MedidaDeCena>;
      /**
       * Monta o que mede, faz o gesto pelo código da janela e devolve um número por medida, ou
       * uma lista de amostras; `{ pulada }` quando a cena não cabe neste aparelho.
       */
      rodar(ctx: { sinal: AbortSignal | null; quadro(): Promise<number> }):
        Promise<Record<string, number | number[]> | { pulada: string }>;
    }
    /** Registra as cenas do app, para o "Medir este aparelho" dele e para o laboratório. */
    function cenas(lista: Cena[]): void;
    /** Roda as cenas registradas, todas ou as de `ids`, e devolve o resultado de cada uma. */
    function rodarCenas(opcoes?: {
      ids?: string[] | null;
      aoProgredir?: ((p: { feitas: number; total: number; cena: string | null }) => void) | null;
      sinal?: AbortSignal | null;
    }): Promise<{
      versao: 1;
      cenas: Array<{ id: string; nome: string; pulada?: string;
        medidas?: Record<string, MedidaDeCena & { valor?: number; amostras?: number[]; faltou?: true }> }>;
    }>;
  }

  namespace midia {
    /** O ganho que o ambiente aplica a este app, de 0 a 1, já com o mudo (mudo é 0). */
    function ganho(): number;
    /** Se o mixer do ambiente deixou este app mudo. */
    function mudo(): boolean;
  }

  namespace salas {
    /** A conexão de um Y.Doc a uma sala, que `entrar` devolve. */
    interface Conexao<Doc = any, Presenca = any> {
      readonly doc: Doc;
      /** O Awareness da sala, quando o app passou `awarenessProtocol` ou `presenca`. */
      readonly presenca: Presenca | null;
      readonly canal: string;
      readonly estado: 'conectando' | 'sincronizado' | 'fora' | 'sem-acesso' | 'apagada' | 'saiu';
      /**
       * `dona`, um papel do portal (`editar`, `comentar`, `ver`) ou um dos que o manifesto
       * do app declara em `recursos.salas.papeis`.
       */
      readonly papel: string | null;
      /** Os canais da sala, como o bilhete diz. Vazio antes do primeiro bilhete. */
      readonly canais: string[];
      /** Se o papel escreve neste canal. O portal descarta a escrita de quem não escreve. */
      readonly podeEscrever: boolean;
      /** Se o papel escreve no canal `canal` da sala. */
      podeEscreverEm(canal: string): boolean;
      /** Resolve no primeiro passo 2 do portal, quando o documento local já tem o da sala. */
      readonly sincronizado: Promise<Conexao<Doc, Presenca>>;
      /** `cb` a cada mudança de estado ou de papel. Devolve a função que cancela. */
      aoMudar(cb: (mudanca: { estado: Conexao['estado']; papel: Conexao['papel'] }) => void): () => void;
      /** Fecha a conexão e grava a cópia local. */
      sair(): Promise<void>;
    }
    /**
     * Liga o Y.Doc do app à sala `id`, pelo protocolo do y-websocket. O SDK não carrega Yjs: o
     * app passa o `Y` e o módulo `y-protocols/awareness` que ele mesmo usa. A conexão pede um
     * bilhete novo a cada volta, reconecta sozinha, e encerra nos estados `sem-acesso` e
     * `apagada`. Fora do ar, o documento segue editável, e a volta junta o que foi escrito.
     */
    function entrar<Doc = any, Presenca = any>(id: string, opcoes: {
      Y: any;
      awarenessProtocol?: any;
      doc?: Doc;
      presenca?: Presenca;
      /** Um canal da sala; o padrão é `documento`. */
      canal?: string;
      guardarLocal?: boolean;
    }): Conexao<Doc, Presenca>;
  }

  /**
   * A aparência do ambiente: a cor de destaque que o usuário escolheu. Reporta, e não escreve. Na
   * origem do shell ela é lida do documento dele; numa página de outra origem, chega pela ponte.
   */
  namespace aparencia {
    /**
     * Os tokens de destaque do ambiente (`--ds-accent`, `--ds-accent-h`, `--ds-accent-bg`,
     * `--ds-sel`), ou `null` quando não há a quem perguntar; `null` quer dizer "não sobrescreva
     * nada".
     */
    function tokens(): Record<string, string> | null;
    /** Avisa quando o usuário troca a cor, e só quando o valor muda. Devolve a função que cancela. */
    function aoMudar(fn: (tokens: Record<string, string> | null) => void): () => void;
  }
}

interface Window {
  vssh: typeof vssh;
}
