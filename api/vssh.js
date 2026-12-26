// O runtime web de um vssh-app: o lado do app na ponte com o shell, servido pelo sistema.
//
// Um app o inclui por um caminho relativo à própria raiz, antes dos scripts dele:
//
//     <script src="_sdk/vssh.js"></script>
//
// O portal responde esse caminho em `/<serverId>/proxy/app/<id>/_sdk/vssh.js`, e o relay do
// cliente de desktop o responde na origem do app. Nenhum app carrega uma cópia, e é isso que
// mantém o SDK igual ao shell que o serve: `vssh.app.capacidades().shellVersion` é o build dos
// dois lados.
//
// O arquivo servido é a junção de três partes, montada no boot do portal (`src/utils/sdk-web.ts`):
// este runtime, escrito à mão; a superfície gerada de `js/app/abi.js`, que entra no lugar do
// comentário-marcador `@superficie` abaixo, com um `vssh.<espaco>.<verbo>()` por entrada da
// tabela e um `vssh.<espaco>.ao('<evento>', cb)` por espaço; e o polyfill de File System Access
// (`fsa.js`).
//
// Este runtime é o que a tabela não descreve: a origem do shell, o transporte das mensagens, o
// comportamento fora do ambiente, o espelho das permissões de arquivo, o volume, a aparência, os
// auxiliares de arraste e a rede que segura o que iria virar aba do navegador. Um auxiliar daqui
// que envolve verbos tem um nome que não é o de verbo nenhum do mesmo espaço, porque a tabela é a
// fonte dos nomes públicos.
//
// Fora do ambiente (`window.parent === window`, o app aberto numa aba solta durante o
// desenvolvimento) nada lança na carga: cada verbo degrada para o equivalente do navegador, para
// um valor vazio ou para uma recusa, conforme a tabela `FORA` abaixo.
//
// Uma plataforma aberta como hiperlink (o Bases, o marimohub) carrega este mesmo arquivo da raiz
// do portal, `<script src="https://<portal>/sdk/vssh.js">`, e só passa a falar com o ambiente
// depois do aperto de mão (`vssh.pronto`, abaixo).
(function () {
  'use strict';

  const emQuadro = window.parent !== window;

  // ── A origem do shell ─────────────────────────────────────────────────────────────────────
  //
  // O shell e o app conferem a origem um do outro em toda mensagem. No portal os dois são servidos
  // na mesma origem; no cliente de desktop cada app tem uma porta própria, e porta é origem. Um
  // `postMessage` com o alvo errado é descartado pelo navegador sem erro, então a origem tem de
  // ser a do pai imediato, que `location.ancestorOrigins` dá sem chance de forja. O `referrer`
  // cobre quem não tem `ancestorOrigins` (reduzido à origem pela política padrão), e
  // `location.origin` é a resposta certa na web, onde os três caminhos coincidem.
  //
  // Aceitar qualquer origem com o `e.source` certo seria um erro: um app pode navegar para fora
  // sozinho, e aí `window.parent` continua sendo o mesmo objeto. A origem é o que separa o shell
  // do que aquela página virou.
  const ORIGEM_DO_PAI = (() => {
    try {
      const a = location.ancestorOrigins;
      if (a && a.length) return a[0];
      if (document.referrer) return new URL(document.referrer).origin;
    } catch { /* referrer ilegível: vale a origem própria */ }
    return location.origin;
  })();

  // Um vssh-app pede `_sdk/vssh.js` à própria origem, e quem responde ali é sempre o sistema (o
  // proxy do portal, o relay do cliente de desktop). Um hiperlink pede o script ao portal, de outra
  // origem, e o pai que importa para ele é esse portal, e nenhum outro: a plataforma pode estar num
  // quadro de qualquer site. A origem do script é a âncora, porque quem a escreveu na página foi o
  // autor da plataforma. Sem `currentScript` (o script como módulo, ou avaliado à mão) vale o
  // caminho do vssh-app.
  const ORIGEM_DO_SCRIPT = (() => {
    try {
      const s = document.currentScript;
      return s && s.src ? new URL(s.src, location.href).origin : null;
    } catch { return null; }
  })();
  const deOutraOrigem = !!ORIGEM_DO_SCRIPT && ORIGEM_DO_SCRIPT !== 'null' && ORIGEM_DO_SCRIPT !== location.origin;

  const ORIGEM_DO_SHELL = deOutraOrigem ? ORIGEM_DO_SCRIPT : ORIGEM_DO_PAI;

  const doShell = (e) => e.origin === ORIGEM_DO_SHELL && e.source === window.parent
    && e.data && e.data.vsshApp === true;

  // ── Em que quadro ─────────────────────────────────────────────────────────────────────────
  //
  // Um vssh-app num quadro está no ambiente desde a carga. Um hiperlink fica `aguardando` até o
  // shell responder ao aperto de mão (o verbo `app.ola`): até lá ele não assume links, nem o
  // `window.open`, nem o menu de contexto da página, e as chamadas esperam a resposta. Sem
  // resposta em cinco segundos, ou com um pai de outra origem que o `ancestorOrigins` já mostra,
  // a página segue como numa aba solta. A conferência que protege a plataforma é a da origem: a
  // mensagem sai com o alvo na origem do portal, e o navegador a descarta quando o pai é outro.
  //
  // No cliente de desktop a plataforma não está num quadro: a janela dela é um <webview>, onde o
  // documento é de cima, e o preload do cliente põe `window.vsshPonteDoCliente` no lugar do pai
  // (`vssh-electron/preload-hiperlink.js`). A ponte dele é o transporte, e o shell confere a origem
  // que o preload lê. Uma página que definisse o objeto sozinha só falaria consigo mesma.
  const PONTE_DO_CLIENTE = (() => {
    const p = !emQuadro && deOutraOrigem ? window.vsshPonteDoCliente : null;
    return p && typeof p.enviar === 'function' && typeof p.ouvir === 'function' ? p : null;
  })();
  // ── Num painel ────────────────────────────────────────────────────────────────────────────
  //
  // Um painel (`vssh.apps.quadro`) é a página de um app num quadro que outro app monta dentro da
  // janela dele, e o pai do quadro é esse app, e não o shell. A página fica fora do ambiente, como
  // numa aba solta: nada dela segue pela ponte para o app que a mostra. O shell marca o endereço
  // com `vssh-painel`, e a página guarda a marca no nome da janela, que segue o quadro quando ele
  // navega para outra página do mesmo app.
  const EM_PAINEL = (() => {
    try {
      if (emQuadro && new URLSearchParams(location.search).has('vssh-painel')) window.name = 'vssh-painel';
      return emQuadro && window.name === 'vssh-painel';
    } catch { return false; }
  })();
  let noAmbiente = emQuadro && !deOutraOrigem && !EM_PAINEL;
  let aguardando = deOutraOrigem && (!!PONTE_DO_CLIENTE || (emQuadro && (!location.ancestorOrigins
    || !location.ancestorOrigins.length || location.ancestorOrigins[0] === ORIGEM_DO_SCRIPT)));
  let confirmar = () => {};
  const pronto = aguardando ? new Promise((r) => { confirmar = r; }) : Promise.resolve(noAmbiente);

  /** Roda `fn` quando a página está no ambiente: agora, depois do aperto de mão, ou nunca. */
  function noAmbienteFaca(fn) {
    if (aguardando) pronto.then((sim) => { if (sim) fn(); });
    else if (noAmbiente) fn();
  }

  // ── O transporte ──────────────────────────────────────────────────────────────────────────
  //
  // Toda chamada com resposta tem prazo, e o prazo vem do ritmo declarado na tabela: cinco
  // segundos para o que não depende de uma pessoa, dez minutos para um diálogo, um seletor ou os
  // bytes de um arquivo inteiro atravessando a ponte. Um shell que não conhece o verbo responde
  // `ok: false` na hora; o prazo é para o shell mudo, que sem ele deixaria a promessa pendurada
  // para sempre, sem rastro no console.
  const pendentes = new Map();
  let seq = 0;
  const ouvintes = new Map();

  /** Manda ao shell: ao pai, na origem dele, ou pela ponte do cliente de desktop. */
  function aoShell(mensagem) {
    if (PONTE_DO_CLIENTE) PONTE_DO_CLIENTE.enviar(mensagem);
    else window.parent.postMessage(mensagem, ORIGEM_DO_SHELL);
  }

  window.addEventListener('message', (e) => { if (doShell(e)) receber(e.data); });
  if (PONTE_DO_CLIENTE) PONTE_DO_CLIENTE.ouvir((m) => { if (m && m.vsshApp === true) receber(m); });

  function receber(m) {
    if (m.type === 'result' && m.requestId === OLA) { respostaDoOla(m); return; }
    if (m.type === 'result') {
      const p = pendentes.get(m.requestId);
      if (!p) return;
      pendentes.delete(m.requestId);
      clearTimeout(p.timer);
      if (m.ok) {
        const traduzir = RESPOSTAS[p.nome];
        p.resolve(traduzir ? traduzir(m.value) : m.value);
      } else {
        p.reject(new Error(m.value || `${p.nome} falhou`));
      }
      return;
    }
    if (m.type === 'grants') adotar(m.paths);
    if (m.type === 'spelling-menu') ortografiaNoMenu = m.inMenu === true;
    if (m.type === 'volume') { ganho = limitar(m.gain); mudo = !!m.muted; aplicarVolume(); }
    if (m.type === 'appearance') tokensRecebidos = m.tokens && typeof m.tokens === 'object' ? m.tokens : null;
    if (m.type === 'ajuda-mostrar') ajudaMostrar(m);
    if (m.type === 'ajuda-gesto') ajudaGesto(m);
    if (m.type === 'ajuda-fazer') ajudaFazer(m);
    if (m.type === 'ajuda-modo') ajudaModo(m);
    if (m.type === 'bancada-rodar') bancadaRodar(m);
    entregar(m);
  }

  function entregar(m) {
    const cbs = ouvintes.get(m.type);
    if (!cbs) return;
    for (const cb of [...cbs]) {
      try { cb(m); } catch (err) { console.warn(`[vssh] ouvinte de ${m.type}:`, err); }
    }
  }

  // ── O aperto de mão ───────────────────────────────────────────────────────────────────────
  //
  // Só um hiperlink aperta a mão. O pedido se repete a cada meio segundo, porque a página pode
  // rodar este script antes de a janela do shell terminar de montar, e todas as voltas usam o
  // mesmo `requestId`: a primeira resposta decide. A resposta traz os tokens de destaque, que uma
  // página de outra origem não lê do documento do shell.
  let tokensRecebidos = null;
  const OLA = `ola-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let respostaDoOla = () => {};
  if (aguardando) {
    const mandar = () => {
      try { aoShell({ vsshApp: true, type: 'vssh-ola', requestId: OLA }); }
      catch { /* sem pai alcançável: o prazo decide */ }
    };
    const repetir = setInterval(mandar, 500);
    const concluir = (valor) => {
      if (!aguardando) return;
      aguardando = false;
      clearInterval(repetir);
      clearTimeout(prazo);
      noAmbiente = !!valor;
      confirmar(noAmbiente);
      if (valor && valor.tokens && typeof valor.tokens === 'object') {
        tokensRecebidos = valor.tokens;
        entregar({ type: 'appearance', tokens: valor.tokens });
      }
    };
    respostaDoOla = (m) => concluir(m.ok ? (m.value || {}) : null);
    const prazo = setTimeout(() => concluir(null), 5000);
    mandar();
  }

  function chamar(nome, mensagem, prazo) {
    if (aguardando) return pronto.then(() => chamar(nome, mensagem, prazo));
    if (!noAmbiente) return foraDoAmbiente(nome, mensagem);
    const requestId = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendentes.delete(requestId);
        reject(new Error(`sem resposta do shell para ${nome}`));
      }, prazo);
      pendentes.set(requestId, { nome, resolve, reject, timer });
      const m = PEDIDOS[nome] ? PEDIDOS[nome](mensagem) : mensagem;
      aoShell({ vsshApp: true, requestId, ...m });
    });
  }

  function disparar(nome, mensagem) {
    if (aguardando) { pronto.then((sim) => { if (sim) disparar(nome, mensagem); }); return true; }
    if (!noAmbiente) return false;
    aoShell({ vsshApp: true, ...mensagem });
    return true;
  }

  /**
   * Assina um evento do shell pelo nome público e devolve a função que cancela. O que chega ao
   * `cb` já tem os nomes públicos dos campos; o nome do fio fica do lado de cá. Um evento que a
   * tabela não declara lança, porque um `ao('aberura', …)` que ficasse mudo custaria uma tarde.
   */
  function escutar(espaco, evento, cb) {
    const decl = EVENTOS[espaco] && EVENTOS[espaco][evento];
    if (!decl) throw new Error(`evento desconhecido: ${espaco}.${evento}`);
    const [fio, campos] = decl;
    const ouvinte = (m) => {
      const publico = {};
      for (const [nome, noFio] of Object.entries(campos)) publico[nome] = m[noFio];
      cb(publico);
    };
    let cbs = ouvintes.get(fio);
    if (!cbs) { cbs = new Set(); ouvintes.set(fio, cbs); }
    cbs.add(ouvinte);
    return () => { cbs.delete(ouvinte); };
  }

  // ── Fora do ambiente ──────────────────────────────────────────────────────────────────────
  //
  // O que cada verbo com resposta faz numa aba solta, por nome público. Quem não está aqui é
  // recusado com uma promessa rejeitada, e um verbo sem resposta vira um `false` sem efeito. Os
  // seletores respondem `null` em vez de abrir um `<input type=file>`: um File do navegador não
  // tem caminho no servidor, e um valor com cara de caminho que não resolve do outro lado é pior
  // que nada.
  const registrar = (m) => { console.info(`[vssh] ${m.title ? `${m.title}: ` : ''}${m.message}`); return null; };
  const FORA = {
    'app.capacidades': () => ({ host: 'none', shellVersion: null, verbos: [], eventos: [] }),
    'avisos.notificar': registrar,
    'avisos.avisar': registrar,
    'avisos.atividade': (m) => { console.info(`[vssh:atividade] ${m.chave}`, m.item); return null; },
    'avisos.encerrarAtividade': (m) => { console.info(`[vssh:atividade] ${m.chave} encerrada`); return null; },
    'avisos.bandeja': () => false,
    'avisos.tirarDaBandeja': () => false,
    'dialogos.mostrar': (m) => { window.alert(m.message); },
    'dialogos.erro': (m) => { window.alert(m.message); },
    'dialogos.confirmar': (m) => window.confirm(m.message),
    'dialogos.perguntar': (m) => window.prompt(m.message, m.value ?? ''),
    'dialogos.senha': (m) => window.prompt(m.message),
    'dialogos.menuDeContexto': () => null,
    'arquivos.escolherArquivo': () => null,
    'arquivos.escolherArquivos': () => null,
    'arquivos.escolherDestino': () => null,
    'arquivos.escolherPasta': () => null,
    'arquivos.permissoes': (m) => (m.path ? null : []),
    'arquivos.recentes': () => ({ itens: [] }),
    'arquivos.lembrarRecente': () => ({ registrado: false }),
    'arquivos.esquecerRecentes': () => ({ esquecidos: 0 }),
    'arquivos.areaDeTransferencia': () => null,
    'arquivos.copiarParaAreaDeTransferencia': () => false,
    'arquivos.abrirLink': (m) => { window.open(m.url, '_blank', 'noopener'); return null; },
    'janela.abrir': (m) => !!window.open(m.rota || '', '_blank', 'noopener'),
    'segredos.listar': () => null,
    'segredos.pedir': () => null,
    'segredos.apagar': () => null,
    'impressao.imprimir': () => false,
  };

  function foraDoAmbiente(nome, mensagem) {
    const f = FORA[nome];
    if (!f) return Promise.reject(new Error(`fora do ambiente VSSH: ${nome}`));
    return new Promise((resolve) => resolve(f(mensagem)));
  }

  // O que muda de forma entre o fio e o app, nos dois sentidos. Bytes viajam em base64 porque um
  // `ArrayBuffer` não atravessa o `postMessage` entre os dois documentos sem cópia; o app entrega
  // e recebe `Uint8Array`. A codificação vai em blocos porque `String.fromCharCode(...u8)` estoura
  // a pilha num arquivo grande. Uma string em `escreverBytes` já é base64 e passa como veio.
  const bytesDe = (base64) => {
    const bin = atob(String(base64 || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  const paraBase64 = (bytes) => {
    if (typeof bytes === 'string') return bytes;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let bin = '';
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  const PEDIDOS = {
    'arquivos.escreverBytes': (m) => ({ ...m, base64: paraBase64(m.base64) }),
  };
  const RESPOSTAS = {
    'arquivos.lerBytes': (r) => bytesDe(r && r.base64),
  };

  /** O que a superfície gerada usa: o transporte, por nome de verbo, e a tabela de eventos. */
  const ponte = { chamar, disparar, escutar };
  const EVENTOS = {};
  const vssh = {};
  // Lido na hora: num hiperlink ele vira `true` quando o shell responde ao aperto de mão.
  Object.defineProperty(vssh, 'noAmbiente', { enumerable: true, get: () => noAmbiente });
  // Num painel, a origem do app que o mostra, para a página conferir as mensagens dele e responder.
  vssh.painel = EM_PAINEL ? Object.freeze({ origem: ORIGEM_DO_PAI }) : null;
  /** Resolve com `noAmbiente` assim que ele é definitivo: na carga, ou depois do aperto de mão. */
  vssh.pronto = pronto;

  // ── A superfície gerada de js/app/abi.js ────────────────────────────────────────────────
  //
  // Um verbo por entrada da tabela, com o nome público na chamada e o nome do fio na mensagem.
  // Quem responde vira `chamar`, uma promessa com prazo pelo ritmo; quem não responde vira
  // `disparar`. Este trecho é reescrito no boot do portal: quem quer mudar um verbo edita a
  // tabela. `ponte` e `EVENTOS` são do runtime, declarados logo acima.

  EVENTOS.app = {
    // Os tokens de destaque do ambiente, quando a pessoa troca a cor. Chega a quem não alcança o documento do shell, que é a página de outra origem.
    aparencia: ['appearance', { tokens: 'tokens' }],
    // O novo idioma do ambiente (`pt-BR`, `en` ou `es`), emitido quando a pessoa troca a preferência em Configurações.
    idioma: ['language-change', { idioma: 'idioma' }],
    // O contexto com que o app foi aberto ("abrir aqui", "abrir com", um item da jump list). Chega depois do load, e de novo quando uma ação alcança uma janela que já está aberta. `item` é o `id` do item de `contributes.contextMenu` que a pessoa clicou, e é por ele que um app com mais de um item no mesmo arquivo sabe qual foi. `pagina` é a página em que outro app pediu o arquivo (`arquivos.abrir`), num PDF. Com `tipo: 'arquivo'`, o arquivo chega já concedido ao app, como se a pessoa o tivesse escolhido no seletor: o app lê e grava nele pelos verbos de `arquivos`. Uma pasta não é concedida.
    abertura: ['open-context', { caminho: 'path', url: 'url', tipo: 'tipo', rota: 'rota', item: 'item', pagina: 'page' }],
  };
  EVENTOS.janela = {
    // As abas que a sessão anterior deixou salvas, mandadas uma vez, no load do iframe de um app com `richChrome`. Chega mesmo sem nada salvo (`abas: null`), para o app nunca decidir sozinho se cria uma aba inicial.
    restaurarAbas: ['restore-tabs', { abas: 'tabs', sessaoAtiva: 'activeSessionName' }],
    // A pessoa clicou numa aba da barra de título.
    ativarAba: ['activate-tab', { abaId: 'tabId' }],
    // A pessoa clicou no fechar de uma aba, ou em "Fechar aba" no menu do cabeçalho.
    fecharAba: ['close-tab', { abaId: 'tabId' }],
    // A pessoa clicou no `+` da barra de abas, ou em "Nova aba" no menu do cabeçalho.
    novaAba: ['new-tab', {}],
    // A pessoa pediu para fechar a janela de um app que ligou `perguntarAoFechar`. A janela continua aberta até o app chamar `fechar()`.
    fechamentoPedido: ['close-requested', {}],
    // A janela foi maximizada, restaurada ou encaixada numa zona da tela, por qualquer caminho: o botão, o duplo-clique, o menu do cabeçalho, a barra de tarefas ou o arraste até a borda.
    estado: ['window-state', { maximizada: 'maximizada', encaixe: 'encaixe' }],
  };
  EVENTOS.arquivos = {
    // A lista completa do que este app pode tocar. Chega no load da janela e a cada mudança (uma escolha num seletor, uma revogação no menu da janela), e substitui a anterior: o shell é a fonte, e uma revogação lá apaga aqui.
    permissoesMudaram: ['grants', { caminhos: 'paths' }],
    // Algo mudou sob um caminho vigiado. `encerrado` é o shell dizendo que a assinatura acabou de vez, porque a conexão com o servidor desistiu de reconectar; avisar é melhor que seguir calado fingindo que vigia.
    arquivoMudou: ['fs-change', { vigia: 'watchId', caminho: 'path', encerrado: 'closed' }],
    // A área de transferência de arquivos mudou, por qualquer janela: o usuário copiou no gerenciador e voltou para o app. Sem o evento, o app só descobriria perguntando em laço.
    areaDeTransferenciaMudou: ['clipboard-change', { conteudo: 'clipboard' }],
  };
  EVENTOS.avisos = {
    // A pessoa clicou numa ação de uma notificação deste app. Chega à janela do app que teve foco por último, e a ela só.
    acaoDeNotificacao: ['notify-action', { notificacaoId: 'notificationId', acaoId: 'actionId' }],
    // A pessoa clicou numa ação de uma atividade declarada por esta janela. `chave` é a que o app escolheu, sem o prefixo do ambiente.
    acaoDeAtividade: ['live-action', { chave: 'chave', acaoId: 'actionId' }],
    // A pessoa clicou no ícone da bandeja (`click`) ou escolheu um item do menu dele (`menu`, com o `menuId` do item). O shell não interpreta o id; quem sabe o que ele significa é o app.
    acaoNaBandeja: ['tray-event', { evento: 'event', menuId: 'menuId' }],
  };
  EVENTOS.dialogos = {
    // Se o menu de contexto deste ambiente traz a correção ortográfica de um campo editável. Chega no load da janela, e só no cliente de desktop. O SDK já o usa em `vssh.dialogos.menuDoEvento`, que deixa o `contextmenu` passar quando ele é `true`.
    ortografia: ['spelling-menu', { noMenu: 'inMenu' }],
  };
  EVENTOS.segredos = {
  };
  EVENTOS.salas = {
    // A lista de salas deste app mudou para a pessoa: um convite chegou, ela saiu ou foi tirada de uma sala, uma sala trocou de nome ou foi apagada. O evento não traz a lista; quem a mostra chama `listar` de novo. Chega a todas as janelas do app.
    mudaram: ['salas-changed', {}],
  };
  EVENTOS.apps = {
  };
  EVENTOS.pessoas = {
  };
  EVENTOS.configuracoes = {
  };
  EVENTOS.midia = {
    // O volume que o mixer do ambiente aplica a este app, de 0 a 1, com o mudo à parte. Chega no load da janela e a cada mexida no mixer. O SDK já o aplica à mídia e ao GainNode do app; um app só lê isto para desenhar o próprio controle.
    volume: ['volume', { ganho: 'gain', mudo: 'muted' }],
    // A central de mídia pedindo a faixa anterior ou a próxima ao app que declarou o transporte.
    acao: ['media-acao', { acao: 'acao' }],
  };
  EVENTOS.impressao = {
  };
  EVENTOS.ajuda = {
    // O shell pede o retângulo de um controle do app, pelo seletor (como `[data-ajuda="transcrever"]`) ou pelo nome que a pessoa lê. Com `alvo` nulo, o pedido acaba. O SDK atende sozinho.
    mostrar: ['ajuda-mostrar', { pedido: 'pedido', alvo: 'alvo' }],
    // O shell pede o aviso do gesto de um passo no controle. Com `tipo` nulo, o pedido acaba. O SDK atende sozinho.
    gesto: ['ajuda-gesto', { pedido: 'pedido', alvo: 'alvo', tipo: 'tipo', tecla: 'tecla' }],
    // O "Fazer por mim" de um passo pede ao quadro o gesto no controle: o clique (o direito, o duplo) ou o texto num campo. O SDK atende sozinho e responde com `feito`.
    fazer: ['ajuda-fazer', { pedido: 'pedido', alvo: 'alvo', verbo: 'verbo', botao: 'botao', texto: 'texto' }],
    // O modo "O que é isto?" ligou ou desligou. O SDK atende sozinho.
    modo: ['ajuda-modo', { ligado: 'ligado' }],
  };
  EVENTOS.aparelho = {
    // O perfil novo, na forma de `perfil()`, a cada medida completa do aparelho: a que o ambiente faz sozinho depois de abrir e a que a pessoa pede em Configurações > Sobre.
    mudou: ['aparelho-mudou', { perfil: 'perfil' }],
  };
  EVENTOS.desempenho = {
  };
  EVENTOS.gpu = {
  };

  // ── app: Quem o app é e em que ambiente ele está: as capacidades do shell, os verbos disponíveis, o título que a janela mostra e a rota que a sessão restaura.
  vssh.app = {
    // O aperto de mão com que o SDK confirma que está numa janela do ambiente, antes de assumir os links, o `window.open` e o menu de contexto da página. O SDK o manda sozinho ao carregar; a resposta vem da origem do shell, e é dela que ele passa a conferir as mensagens. Traz também os tokens de destaque do ambiente.
    ola: () => ponte.chamar('app.ola', { type: 'vssh-ola' }, 5000),
    // O bilhete com que uma plataforma aberta como hiperlink reconhece a pessoa: `{ bilhete, expira }`, um JWT RS256 de 60 s que o portal assina para a origem da plataforma. O backend dela o confere pela chave em `/.well-known/jwks.json` do portal (`typ` `vssh-bilhete+jwt`, `aud` na origem dela, o `jti` guardado até o `exp`) e abre a sessão própria. Antes de emitir, o portal confere a política da aplicação da plataforma no Authentik. Só a janela de um hiperlink recebe o bilhete; um vssh-app roda na estação, como a pessoa.
    identidade: () => ponte.chamar('app.identidade', { type: 'identity' }, 5000),
    // O ambiente em que o app está: o cliente que serve o shell (`host`: `navegador`, `cliente-de-desktop` ou `chromeos`; `none` fora do ambiente), o build do shell (`shellVersion`, um hash que identifica o que a aba baixou e que um relato de erro cita; ele não se compara) e a lista de verbos e eventos desta tabela. Com a lista, o app decide sozinho se o shell em que caiu tem o que ele precisa.
    capacidades: () => ponte.chamar('app.capacidades', { type: 'capabilities' }, 5000),
    // O idioma ativo do ambiente (`pt-BR`, `en` ou `es`). Também chega no aperto de mão (`ola`) e pelo evento `idioma` quando a pessoa troca nas Configurações.
    idioma: () => ponte.chamar('app.idioma', { type: 'language' }, 5000),
    // O título que a janela mostra na barra de título, na barra de tarefas e no Alt+Tab. O app o reporta sempre que o dele muda; o shell corta em 200 caracteres.
    titulo: (titulo) => ponte.disparar('app.titulo', { type: 'title', title: titulo }),
    // Onde o app está, para a sessão o reabrir no mesmo lugar: um caminho dentro do app, que o ambiente cola na URL quando restaura a janela. Uma rota que sai do app (um esquema, um caminho absoluto, um `..`) é recusada no console, sem resposta.
    lembrarRota: (rota) => ponte.disparar('app.lembrarRota', { type: 'rota', rota: rota }),
    // Um erro do app, para o log do ambiente, onde quem mantém o sistema o lê ao lado do que aconteceu no portal. O SDK chama este verbo sozinho a cada exceção sem tratamento e a cada promessa rejeitada sem `catch` dentro do app; o app o chama com `tipo: 'relatado'` para um erro que ele mesmo tratou e quer registrar. O shell carimba o id do app, corta a mensagem em 1000 caracteres e a pilha em 8000, tira a query da fonte, e manda o mesmo erro uma vez a cada dez minutos.
    relatarErro: (mensagem, pilha, fonte, linha, coluna, tipo) => ponte.disparar('app.relatarErro', { type: 'error-report', message: mensagem, stack: pilha, source: fonte, line: linha, column: coluna, kind: tipo }),
    // Assina um evento deste espaço (aparencia, idioma, abertura) e devolve a função que cancela.
    ao: (evento, cb) => ponte.escutar('app', evento, cb),
  };

  // ── janela: A janela do app: controlada em runtime pelo app que a ocupa, e declarada no manifesto para quem a abre.
  vssh.janela = {
    // Outra janela deste app, e a rota decide o que vai dentro dela: sem rota, uma cópia da mesma página; com rota (`?painel=notas`), um painel ou um segundo documento. O backend continua sendo um só, e a janela nova leva o título e o ícone do app. O shell recusa uma rota que sai do app (um esquema, um caminho absoluto, um `..`) e responde `false`.
    abrir: (rota, titulo, largura, altura) => ponte.chamar('janela.abrir', { type: 'window', op: 'open', rota: rota, title: titulo, width: largura, height: altura }, 5000),
    // Recolhe a janela para a barra de tarefas. Uma janela já minimizada fica como está.
    minimizar: () => ponte.disparar('janela.minimizar', { type: 'window', op: 'minimize' }),
    // O SDK chama este verbo sozinho com as teclas que são do ambiente inteiro (Alt+Tab, Alt+F4, F11, Ctrl+Shift+Esc, as combinações com Super e, fora de um campo de texto, Alt+[, Alt+], Alt+= e Alt+-). O shell só as aceita da janela em foco. Um app que trata a tecla por conta própria (`preventDefault` no `keydown`) fica com ela.
    tecla: (key, code, alt, ctrl, shift, meta, solta) => ponte.disparar('janela.tecla', { type: 'window', op: 'tecla', key: key, code: code, alt: alt, ctrl: ctrl, shift: shift, meta: meta, solta: solta }),
    // Ocupa a área de trabalho inteira. Uma janela já maximizada fica como está.
    maximizar: () => ponte.disparar('janela.maximizar', { type: 'window', op: 'maximize' }),
    // Devolve a janela ao tamanho normal: tira da barra de tarefas a que está minimizada, e desmaximiza a que está maximizada.
    restaurar: () => ponte.disparar('janela.restaurar', { type: 'window', op: 'restore' }),
    // Traz a janela para a frente das outras e lhe dá o foco.
    focar: () => ponte.disparar('janela.focar', { type: 'window', op: 'focus' }),
    // Fecha a janela pelo mesmo caminho do botão de fechar, sem passar por `perguntarAoFechar`. Quando ela é a última do app, o backend segue o que `backend.aoFechar` declara no manifesto.
    fechar: () => ponte.disparar('janela.fechar', { type: 'window', op: 'close' }),
    // Como a janela está agora: `maximizada`, e `encaixe` com a zona da tela que ela ocupa (`left`, `top-right`, ...) ou `null`. É para quem desenha a própria barra de título e mostra o botão de restaurar no lugar do de maximizar; as mudanças seguintes chegam pelo evento `estado`.
    estado: () => ponte.chamar('janela.estado', { type: 'window', op: 'state' }, 5000),
    // Com `ligado`, fechar a janela pelo botão, pelo menu ou pela barra de tarefas não fecha: o shell manda `fechamentoPedido` ao app, que pergunta o que precisar e chama `fechar()` quando for o caso. É para quem tem o que perder, como um documento que nunca foi salvo, e se desliga quando deixa de ter. Um app que não responde ao pedido não prende a janela: a pessoa que tenta fechar de novo, alguns segundos depois, recebe do shell a escolha de fechar mesmo assim.
    perguntarAoFechar: (ligado) => ponte.disparar('janela.perguntarAoFechar', { type: 'window', op: 'ask-before-close', on: ligado }),
    // Começa a arrastar a janela a partir de um ponto do documento do app, para quem declarou `cabecalho: "app"` e desenha a própria barra de título. `x` e `y` dizem onde no quadro do app a pessoa o agarrou (`clientX`, `clientY`); `telaX` e `telaY` fixam a referência de tela para o resto do gesto (`screenX`, `screenY`). O app captura o ponteiro e conta o gesto inteiro: este começo, cada ponto por `arrastarPara`, e o fim por `terminarArraste`. Uma janela maximizada ignora o pedido, como ignora o cabeçalho padrão.
    arrastar: (x, y, telaX, telaY) => ponte.disparar('janela.arrastar', { type: 'window', op: 'drag-start', x: x, y: y, telaX: telaX, telaY: telaY }),
    // Um ponto do arraste em curso, em coordenada de tela (`screenX`, `screenY`). A coordenada é de tela porque o quadro do app se move junto com a janela, e um ponto relativo a ele dependeria do que o gesto acabou de mudar. Sem arraste começado, o shell ignora.
    arrastarPara: (telaX, telaY) => ponte.disparar('janela.arrastarPara', { type: 'window', op: 'drag-move', telaX: telaX, telaY: telaY }),
    // O fim do arraste, no `pointerup` ou `pointercancel` do app. Sem ele a janela continua seguindo o ponteiro depois que a pessoa solta o botão.
    terminarArraste: () => ponte.disparar('janela.terminarArraste', { type: 'window', op: 'drag-end' }),
    // O duplo-clique da barra de título de quem tem `cabecalho: "app"`: maximiza a janela normal e restaura a maximizada.
    alternarMaximizado: () => ponte.disparar('janela.alternarMaximizado', { type: 'window', op: 'toggle-maximize' }),
    // O menu de contexto do cabeçalho (mover, maximizar, fechar, o log do backend), aberto no ponto `x`, `y` do quadro do app. O shell traduz o ponto para a tela dele.
    menuDoCabecalho: (x, y) => ponte.disparar('janela.menuDoCabecalho', { type: 'window', op: 'head-menu', x: x, y: y }),
    // A lista de abas de um app com `richChrome`, que o shell desenha na barra de título. O app a manda inteira a cada mudança; o shell responde aos cliques pelos eventos `ativarAba`, `fecharAba` e `novaAba`. Só texto atravessa: o shell monta cada aba com o `title` que recebeu. Uma aba com `sessionName` volta na sessão seguinte pelo evento `restaurarAbas`. Sem `richChrome` no manifesto, o shell ignora a lista.
    abas: (abas, abaAtiva) => ponte.disparar('janela.abas', { type: 'tabs', tabs: abas, activeTabId: abaAtiva }),
    // Assina um evento deste espaço (restaurarAbas, ativarAba, fecharAba, novaAba, fechamentoPedido, estado) e devolve a função que cancela.
    ao: (evento, cb) => ponte.escutar('janela', evento, cb),
  };

  // ── arquivos: Ler e escrever com o consentimento do usuário, escolher, vigiar, abrir, abrir com, arrastar, e a área de transferência de arquivos.
  vssh.arquivos = {
    // As entradas de uma pasta concedida: `{ path, items }`, com nome, tipo e tamanho de cada item.
    listar: (caminho) => ponte.chamar('arquivos.listar', { type: 'fs', op: 'list', path: caminho }, 5000),
    // O que um caminho é: tamanho, data de modificação, `isFile`, `isDirectory` e o tipo MIME. Um caminho que não existe responde 404, e o app que sonda antes de criar lê isso como resposta.
    consultar: (caminho) => ponte.chamar('arquivos.consultar', { type: 'fs', op: 'stat', path: caminho }, 5000),
    // O conteúdo de um arquivo, como texto.
    ler: (caminho) => ponte.chamar('arquivos.ler', { type: 'fs', op: 'read', path: caminho }, 5000),
    // O conteúdo de um arquivo, em bytes. No fio ele viaja em base64, porque um `ArrayBuffer` não atravessa o `postMessage` entre os dois documentos sem cópia; o SDK o devolve como `Uint8Array`.
    lerBytes: (caminho) => ponte.chamar('arquivos.lerBytes', { type: 'fs', op: 'readBytes', path: caminho }, 600000),
    // Grava texto num arquivo, criando ou substituindo. Com `seNovo`, só cria: um arquivo que já existe fica como está, e a promessa falha com 409.
    escrever: (caminho, conteudo, seNovo) => ponte.chamar('arquivos.escrever', { type: 'fs', op: 'write', path: caminho, content: conteudo, seNovo: seNovo }, 5000),
    // Grava bytes num arquivo, criando ou substituindo. É a rota de um binário: um PNG passado por `escrever` sairia corrompido sem aviso, porque aquela rota é de texto. O SDK codifica os bytes em base64 para o fio; uma string já é base64 e passa como veio.
    escreverBytes: (caminho, bytes) => ponte.chamar('arquivos.escreverBytes', { type: 'fs', op: 'writeBytes', path: caminho, base64: bytes }, 600000),
    // Cria uma pasta.
    criarPasta: (caminho) => ponte.chamar('arquivos.criarPasta', { type: 'fs', op: 'mkdir', path: caminho }, 5000),
    // Apaga de vez um arquivo ou uma pasta com o conteúdo dela. A lixeira fica de fora; quem quer o caminho com desfazer usa o gerenciador de arquivos.
    apagar: (caminho) => ponte.chamar('arquivos.apagar', { type: 'fs', op: 'delete', path: caminho }, 5000),
    // Se um caminho existe: `{ exists }`. Só o 404 do servidor vira `false`; permissão negada e servidor fora lançam, porque "não pude perguntar" e "não existe" pedem do app ações opostas.
    existe: (caminho) => ponte.chamar('arquivos.existe', { type: 'fs', op: 'exists', path: caminho }, 5000),
    // Renomeia, e é também o mover, como o `mv`. Origem e destino precisam estar concedidos. Um destino que já existe falha; `overwrite` substitui, e precisa ser dito, porque perder um arquivo em silêncio não tem desfazer.
    renomear: (origem, destino, politica) => ponte.chamar('arquivos.renomear', { type: 'fs', op: 'rename', from: origem, to: destino, policy: politica }, 5000),
    // Copia. Origem e destino precisam estar concedidos, e um destino que já existe segue a política de `renomear`.
    copiar: (origem, destino, politica) => ponte.chamar('arquivos.copiar', { type: 'fs', op: 'copy', from: origem, to: destino, policy: politica }, 5000),
    // Assina as mudanças numa pasta, venham de onde vierem: outro editor, o terminal, um upload pelo gerenciador de arquivos. Um arquivo pedido vigia a pasta dele, e as subpastas ficam de fora: quem mostra uma árvore vigia cada pasta que mostra. A resposta confirma a assinatura; cada mudança chega depois pelo evento `arquivoMudou`, com o `vigia` que o app escolheu e a pasta que mudou. Uma janela vigia até 16 pastas, e as assinaturas morrem com ela.
    vigiar: (caminho, vigia) => ponte.chamar('arquivos.vigiar', { type: 'fs', op: 'watch', path: caminho, watchId: vigia }, 5000),
    // Encerra uma assinatura de `vigiar`. A janela vigia até 16 pastas, e encerrar a que deixou de servir é o que mantém as outras cabendo.
    pararDeVigiar: (vigia) => ponte.chamar('arquivos.pararDeVigiar', { type: 'fs', op: 'unwatch', watchId: vigia }, 5000),
    // Abre o seletor de arquivo do sistema e responde com o caminho escolhido, ou `null` se o usuário cancelou. O `filtro` é uma lista de grupos no estilo do Qt: `Imagens (*.png *.jpg);;Tudo (*)`. Escolher é consentir: o caminho passa a estar concedido a este app, e a concessão sobrevive à janela e à sessão.
    escolherArquivo: (titulo, filtro, pasta, nome) => ponte.chamar('arquivos.escolherArquivo', { type: 'pick', variant: 'open', title: titulo, filter: filtro, dir: pasta, name: nome }, 600000),
    // O seletor de `escolherArquivo`, em que a pessoa marca um ou mais arquivos da mesma pasta (Ctrl e Shift com o clique), e a resposta é a lista dos caminhos escolhidos, ou `null` se ela cancelou. Cada caminho passa a estar concedido a este app. É o seletor de quem anexa vários arquivos de uma vez.
    escolherArquivos: (titulo, filtro, pasta) => ponte.chamar('arquivos.escolherArquivos', { type: 'pick', variant: 'openMany', title: titulo, filter: filtro, dir: pasta }, 600000),
    // Abre o seletor de "salvar como", com `nome` sugerido, e responde com o caminho onde gravar, ou `null` se o usuário cancelou. O caminho escolhido fica concedido a este app.
    escolherDestino: (titulo, filtro, pasta, nome) => ponte.chamar('arquivos.escolherDestino', { type: 'pick', variant: 'save', title: titulo, filter: filtro, dir: pasta, name: nome }, 600000),
    // Abre o seletor de pasta e responde com o caminho escolhido, ou `null` se o usuário cancelou. A pasta inteira fica concedida a este app, e é assim que um app trabalha numa árvore sem pedir arquivo a arquivo.
    escolherPasta: (titulo, pasta) => ponte.chamar('arquivos.escolherPasta', { type: 'pick', variant: 'directory', title: titulo, dir: pasta }, 600000),
    // Os arquivos que a pessoa abriu ou salvou por último com este app, do mais novo ao mais antigo: `{ itens }`, cada um com `caminho`, `nome`, `tamanho`, `modificado` (em segundos), `em` (o instante do uso, em ms) e `acao` (`aberto` ou `salvo`). Entram o arquivo que ela escolheu num seletor deste app e o que o ambiente abriu nele. `limite` vai até 200, e o padrão é 20. A lista vem vazia quando ela desligou os recentes em Configurações, e um arquivo que não existe mais não aparece. Um recente é um caminho: `permissoes(caminho)` diz se o app ainda o abre sem seletor.
    recentes: (limite) => ponte.chamar('arquivos.recentes', { type: 'recentes', limit: limite }, 5000),
    // Põe um arquivo nos recentes deste app, ou o leva ao alto da lista: `acao` é `aberto` (o padrão) ou `salvo`. Serve ao arquivo que o app abre sem o seletor: um recente clicado na tela inicial dele, um arquivo solto na janela, o que a sessão restaurou. O seletor e o "Abrir com" do ambiente já anotam sozinhos. Responde `{ registrado }`, que é `false` quando a pessoa desligou os recentes, numa pasta de rede e num caminho com trecho escondido.
    lembrarRecente: (caminho, acao) => ponte.chamar('arquivos.lembrarRecente', { type: 'recentes-lembrar', path: caminho, acao: acao }, 5000),
    // Tira arquivos dos recentes deste app: os de `caminhos`, ou todos quando a lista não vem. Responde `{ esquecidos }`. Os arquivos continuam no disco, e o que outro app ou o ambiente abriu continua nos recentes deles.
    esquecerRecentes: (caminhos) => ponte.chamar('arquivos.esquecerRecentes', { type: 'recentes-esquecer', paths: caminhos }, 5000),
    // Com `caminho`, se este app pode tocá-lo: `true` ou `false`. Sem, a lista dos caminhos concedidos a ele, com que o app refaz um handle sem abrir seletor. Quem decide é o shell; o espelho que o SDK mantém serve só ao que precisa responder sem esperar.
    permissoes: (caminho) => ponte.chamar('arquivos.permissoes', { type: 'grants', path: caminho }, 5000),
    // O que está na área de transferência de arquivos do ambiente: `{ action, paths }`, ou `null`. É a área do gerenciador de arquivos, que nenhuma API do navegador alcança; texto e imagem vão por `navigator.clipboard`, direto no app.
    areaDeTransferencia: () => ponte.chamar('arquivos.areaDeTransferencia', { type: 'clipboard', op: 'files' }, 5000),
    // Põe caminhos na área de transferência de arquivos, como se o usuário os tivesse copiado no gerenciador, e responde com quantos entraram. Sempre copiar: recortar moveria um arquivo do usuário na próxima colagem a partir de uma mensagem de iframe, e fica com o gerenciador, onde a pessoa vê o que faz.
    copiarParaAreaDeTransferencia: (caminhos) => ponte.chamar('arquivos.copiarParaAreaDeTransferencia', { type: 'clipboard', op: 'setFiles', paths: caminhos }, 5000),
    // Abre um arquivo no visualizador do ambiente que a extensão pede: PDF, vídeo, editor de texto, planilha. O app manda o caminho e não precisa saber em que servidor está. `pagina` abre um PDF nela, no Navegador do ambiente ou no app que abre PDF, que a recebe no evento `abertura`.
    abrir: (caminho, pagina) => ponte.disparar('arquivos.abrir', { type: 'open-file', path: caminho, page: pagina }),
    // Abre uma pasta no gerenciador de arquivos.
    abrirPasta: (caminho) => ponte.disparar('arquivos.abrirPasta', { type: 'open-folder', path: caminho }),
    // Mostra ao usuário os aplicativos que abrem o arquivo, a mesma lista do menu de contexto do gerenciador, e abre no escolhido. Responde com o nome do aplicativo, ou `null` se o usuário cancelou. Sem X11 a lista tem só vssh-apps.
    abrirCom: (caminho) => ponte.chamar('arquivos.abrirCom', { type: 'open-with', path: caminho }, 600000),
    // Abre um link no navegador do ambiente, que resolve a rede a partir do servidor Linux: um `http://localhost:3000` chega ao loopback do servidor, e numa aba de fora chegaria à máquina de quem lê. Só `http` e `https`. Um link cujo host outro app declarou em `opens.urls` vai para esse app; `destino: 'navegador'` pede o navegador mesmo assim.
    abrirLink: (url, destino) => ponte.chamar('arquivos.abrirLink', { type: 'open-url', url: url, destino: destino }, 5000),
    // Avisa que um arraste de arquivos começou dentro do app, com os caminhos absolutos que ele carrega. É o que acende os alvos de soltura do ambiente (a área de trabalho, o gerenciador, a lixeira), que leem um estado do documento do shell que um gesto nascido no iframe não escreve. O SDK o manda de dentro do `dragstart`.
    arrastar: (caminhos) => ponte.disparar('arquivos.arrastar', { type: 'arraste', fase: 'inicio', caminhos: caminhos }),
    // Avisa que o arraste acabou, e apaga o estado. O `dragend` não atravessa documentos, então sem este aviso os alvos do ambiente ficariam acesos para um gesto que já terminou. O SDK o manda sozinho, no `dragend` do app.
    terminarArraste: () => ponte.disparar('arquivos.terminarArraste', { type: 'arraste', fase: 'fim' }),
    // Assina um evento deste espaço (permissoesMudaram, arquivoMudou, areaDeTransferenciaMudou) e devolve a função que cancela.
    ao: (evento, cb) => ponte.escutar('arquivos', evento, cb),
  };

  // ── avisos: Notificação, aviso efêmero, atividade em curso e bandeja, para um app com janela aberta.
  vssh.avisos = {
    // Um fato que aconteceu, gravado no histórico do sino e anunciado num aviso: um caminho, um erro que a pessoa vai querer reencontrar. `nivel` é o tom (cor e ícone); `prioridade` é quanto interromper: `baixa` só marca o sino, `normal` mostra o aviso por alguns segundos, `alta` o deixa na tela até a pessoa responder. Um app não abre modal, e `critica` vira `alta`. A mesma `chave` substitui a notificação anterior no lugar de empilhar. O clique numa das `acoes` volta pelo evento `acaoDeNotificacao`. `abrir` é onde o clique na notificação leva, um caminho dentro do app (`?documento=x`), que chega pelo evento `abertura` quando a janela já está aberta. `figura` é o que aparece à esquerda do título: o ícone do arquivo de que se fala (`arquivo`, com o caminho no servidor) ou uma imagem de dentro do pacote do app (`icone`, com o caminho relativo a ele). O ícone e o nome do app vêm do manifesto. A resposta é o id da notificação.
    notificar: (mensagem, titulo, nivel, prioridade, chave, acoes, abrir, figura) => ponte.chamar('avisos.notificar', { type: 'notify', message: mensagem, title: titulo, level: nivel, prioridade: prioridade, chave: chave, actions: acoes, rota: abrir, figura: figura }, 5000),
    // A frase que se lê e se esquece ("copiado", "salvo"): some sozinha depois de `duracao` milissegundos (4000 por padrão) e não entra no histórico. A mesma `chave` reescreve o aviso que está na tela e recomeça o relógio dele.
    avisar: (mensagem, titulo, nivel, duracao, chave) => ponte.chamar('avisos.avisar', { type: 'toast', message: mensagem, title: titulo, level: nivel, timeout: duracao, chave: chave }, 5000),
    // Uma condição que é verdade agora, na bandeja e no painel de atividades: um progresso, algo tocando. `item` leva `titulo`, `texto`, `formato` (`simples`, `progresso` ou `midia`), `progresso` (`{ feito, total }`, com `unidade: 'bytes'` para o painel mostrar tamanhos, vazão e o tempo que falta, ou `{ indeterminado: true }`) e `acoes`; a mesma `chave` atualiza no lugar, então relatar progresso não empilha linhas. O clique numa ação volta pelo evento `acaoDeAtividade`. A resposta é a chave completa, `app:<id>:<chave>`, que é a que o ambiente usa. Sem `item`, o mesmo fio encerra a atividade, como `encerrarAtividade`.
    atividade: (chave, item) => ponte.chamar('avisos.atividade', { type: 'live', chave: chave, item: item }, 5000),
    // Encerra uma atividade. Sem `registrar` ela some sem deixar rastro, que é o certo para uma indisponibilidade resolvida; com `registrar` (`titulo`, `texto`, `level`) o fim vira uma notificação no histórico, como "550 arquivos copiados". A resposta é a chave completa.
    encerrarAtividade: (chave, registrar) => ponte.chamar('avisos.encerrarAtividade', { type: 'live', item: null, chave: chave, registrar: registrar }, 5000),
    // O ícone do app ao lado do relógio. `item` leva `icon` (nome de ícone do ambiente ou caminho dentro do pacote), `tooltip`, `badge` (`{ count }`, `{ dot: true }` ou `{ text }`) e `menu` (itens com `id` e `label`). É um item por app, e chamar de novo troca o conteúdo sem o ícone mudar de lugar. O clique e a escolha no menu voltam pelo evento `acaoNaBandeja`. A resposta é `true`.
    bandeja: (item) => ponte.chamar('avisos.bandeja', { type: 'tray', op: 'set', item: item }, 5000),
    // Tira o ícone do app da bandeja. A resposta diz se havia um.
    tirarDaBandeja: () => ponte.chamar('avisos.tirarDaBandeja', { type: 'tray', op: 'remove' }, 5000),
    // Assina um evento deste espaço (acaoDeNotificacao, acaoDeAtividade, acaoNaBandeja) e devolve a função que cancela.
    ao: (evento, cb) => ponte.escutar('avisos', evento, cb),
  };

  // ── dialogos: Os diálogos do sistema e o menu de contexto, desenhados pelo shell com os dados que o app manda.
  vssh.dialogos = {
    // Uma caixa de informação com um botão OK. A resposta chega quando a pessoa fecha a caixa.
    mostrar: (mensagem, titulo) => ponte.chamar('dialogos.mostrar', { type: 'dialog', message: mensagem, title: titulo }, 600000),
    // A mesma caixa de `mostrar`, com o tom de erro.
    erro: (mensagem, titulo) => ponte.chamar('dialogos.erro', { type: 'dialog', variant: 'error', message: mensagem, title: titulo }, 600000),
    // Uma pergunta com dois botões, Cancelar e o que confirma, que diz o verbo em `sim` ("Excluir", "Publicar"; "OK" quando não vem). Com `perigo`, o botão que confirma tem a cor de destruir e o foco abre no Cancelar. A caixa mostra o ícone e o nome do app em cima. A resposta é `true` só quando a pessoa confirmou; fechar a caixa vale como cancelar.
    confirmar: (mensagem, titulo, sim, perigo) => ponte.chamar('dialogos.confirmar', { type: 'dialog', variant: 'confirm', message: mensagem, title: titulo, yes: sim, danger: perigo }, 600000),
    // Uma pergunta com de duas a quatro respostas, uma por botão, na ordem dada. A resposta é o `id` da escolhida, ou `null` quando a pessoa fechou a caixa sem escolher. É a pergunta de "Salvar", "Não salvar" e "Cancelar", em que fechar a caixa não pode valer como nenhuma das duas primeiras.
    escolher: (mensagem, opcoes, titulo) => ponte.chamar('dialogos.escolher', { type: 'dialog', variant: 'choice', message: mensagem, options: opcoes, title: titulo }, 600000),
    // Um campo de texto de uma linha. A resposta é o que a pessoa escreveu, ou `null` quando ela cancelou.
    perguntar: (mensagem, valor, titulo) => ponte.chamar('dialogos.perguntar', { type: 'dialog', variant: 'prompt', message: mensagem, value: valor, title: titulo }, 600000),
    // Um campo de senha, com o texto escondido. A resposta é o valor digitado, ou `null` quando a pessoa cancelou. O valor chega ao app; para uma credencial que o app não deve ver, o caminho é `segredos.pedir`.
    senha: (mensagem, titulo) => ponte.chamar('dialogos.senha', { type: 'dialog', variant: 'password', message: mensagem, title: titulo }, 600000),
    // O menu de contexto do ambiente, montado com os itens que o app descreve: `label`, `icon`, `id`, `danger`, `checked`, `disabled`, `separator`, `header` e um nível de `submenu`. `icon` é o nome de um ícone do Tuff (`sigma`, `table`). `x` e `y` são do viewport do app, e o shell soma a posição da janela. A resposta é o `id` do item escolhido (o `label`, quando o item não tem id), e `null` quando a pessoa fechou sem escolher. `ortografia` põe na frente as sugestões do corretor para a palavra errada do clique, e quem o passa é `vssh.dialogos.menuDoEvento`, do runtime: ele só vale num `contextmenu` que o app deixou sem cancelar, e o runtime sabe quando o ambiente o atende. A escolha de uma sugestão troca a palavra no campo e responde `null`.
    menuDeContexto: (x, y, itens, ortografia) => ponte.chamar('dialogos.menuDeContexto', { type: 'context-menu', x: x, y: y, items: itens, spelling: ortografia }, 600000),
    // Assina um evento deste espaço (ortografia) e devolve a função que cancela.
    ao: (evento, cb) => ponte.escutar('dialogos', evento, cb),
  };

  // ── segredos: O cofre: o app pede uma credencial pelo nome, o shell mostra o campo e grava, e o valor nunca passa pelo app. A pessoa confere, troca e apaga o que guardou no Chaveiro, a janela do ambiente que lista as credenciais de todo app.
  vssh.segredos = {
    // Os nomes guardados para este app, em `names`. Só os nomes: o cofre não devolve valor.
    listar: () => ponte.chamar('segredos.listar', { type: 'secrets', op: 'list' }, 5000),
    // Pede à pessoa uma credencial pelo nome (maiúsculas, dígitos e sublinhado, até 64 caracteres). O shell mostra um campo de senha com a `descricao`, grava no servidor e responde `{ names, requerReinicio: true }`; o valor não passa pelo app. O ambiente de um processo é fixado no start, e `requerReinicio` é o app saber que precisa reiniciar para enxergar o segredo. Cancelar responde `{ names: null, cancelado: true }`.
    pedir: (nome, titulo, descricao) => ponte.chamar('segredos.pedir', { type: 'secrets', op: 'set', nome: nome, title: titulo, description: descricao }, 600000),
    // Apaga uma credencial pelo nome. A resposta é `{ names, requerReinicio: true }`, com a lista que sobrou.
    apagar: (nome) => ponte.chamar('segredos.apagar', { type: 'secrets', op: 'del', nome: nome }, 5000),
    // Este espaço não declara eventos: qualquer nome aqui é recusado.
    ao: (evento, cb) => ponte.escutar('segredos', evento, cb),
  };

  // ── salas: As salas de edição: várias pessoas no mesmo documento Yjs, com o portal de relé. Toda sala é de um app, e daqui o app só alcança as dele. Quem conecta o documento é `vssh.salas.entrar(id, { Y, awarenessProtocol })`, o provedor do SDK, que pede um `bilhete` a cada conexão; os verbos abaixo são a lista, a criação, quem entra, os avisos e o bilhete.
  vssh.salas = {
    // As salas deste app em que a pessoa está, as dela e as que dividiram com ela, em `salas`, das mais recentes às mais antigas. Cada uma traz `id`, `titulo`, `papel` (`dona`, `editar`, `comentar` ou `ver`), `criadaEm` e `atualizadaEm`.
    listar: () => ponte.chamar('salas.listar', { type: 'salas', op: 'list' }, 5000),
    // Cria uma sala deste app, com a pessoa como dona, e responde a sala. Sem `titulo`, ela se chama "Sem título".
    criar: (titulo) => ponte.chamar('salas.criar', { type: 'salas', op: 'create', titulo: titulo }, 5000),
    // A sala e quem está nela, em `{ sala, pessoas, grupos, canais, papeis, autoria, historico }`: as pessoas com `usuario`, `nome`, `login`, `iniciais` e `papel`, a dona primeiro, e os grupos com `grupo` e `papel`. `canais`, `papeis` (cada um com `id`, `rotulo` e `escreve`), `autoria` e `historico` são a tabela da sala: a que o manifesto do app declara em `recursos.salas`, ou a do portal. A sala de outro app, ou uma em que a pessoa não está, responde o erro de sala não encontrada.
    ler: (id) => ponte.chamar('salas.ler', { type: 'salas', op: 'get', sala: id }, 5000),
    // Troca o título da sala e responde a sala. Só a dona renomeia.
    renomear: (id, titulo) => ponte.chamar('salas.renomear', { type: 'salas', op: 'rename', sala: id, titulo: titulo }, 5000),
    // Apaga a sala, o documento e os anexos. Só a dona apaga, e quem estava conectado recebe o fechamento 4410.
    apagar: (id) => ponte.chamar('salas.apagar', { type: 'salas', op: 'delete', sala: id }, 5000),
    // Dá a uma pessoa (o `usuario` de `vssh.pessoas.buscar`) um papel na sala (um dos `papeis` que `ler` responde), ou muda o papel dela, e responde a pessoa. Quem não estava na sala recebe o convite no sino. Só a dona dá acesso.
    darAcesso: (id, usuario, papel) => ponte.chamar('salas.darAcesso', { type: 'salas', op: 'share', sala: id, usuario: usuario, papel: papel }, 5000),
    // Tira uma pessoa da sala, e as conexões dela fecham com 4403, a não ser que ela continue num grupo da sala. A dona tira qualquer pessoa, e cada pessoa tira a si mesma (o `usuario` de `vssh.pessoas.eu`). Responde `{ tirado: true }`.
    tirarAcesso: (id, usuario) => ponte.chamar('salas.tirarAcesso', { type: 'salas', op: 'unshare', sala: id, usuario: usuario }, 5000),
    // Dá a um grupo do OIDC um papel na sala: quem está no grupo entra com ele, e quem tem outro caminho até a sala fica com o papel mais forte. Só a dona, e só com um grupo de que ela faz parte. Quem está no grupo recebe o convite. Responde `{ grupo, papel, pessoas }`, com quantas pessoas o grupo tem.
    darAcessoAoGrupo: (id, grupo, papel) => ponte.chamar('salas.darAcessoAoGrupo', { type: 'salas', op: 'share-group', sala: id, grupo: grupo, papel: papel }, 5000),
    // Tira o grupo da sala; quem ficou sem caminho até ela sai com 4403. Só a dona. Responde `{ tirado: true }`.
    tirarAcessoDoGrupo: (id, grupo) => ponte.chamar('salas.tirarAcessoDoGrupo', { type: 'salas', op: 'unshare-group', sala: id, grupo: grupo }, 5000),
    // Avisa de 1 a 20 pessoas da sala de uma menção, de uma resposta ou de um comentário atribuído a elas (`atribuicao`). `ancora` é o id do comentário (letras, dígitos, `_` e `-`, até 64), e o aviso abre o app em `?sala=<id>&comentario=<ancora>`. O texto é do portal, e a mesma âncora não avisa a mesma pessoa duas vezes. Só quem escreve comentários na sala avisa, e só quem está nela recebe. Responde `{ avisados }`.
    avisar: (id, tipo, para, ancora) => ponte.chamar('salas.avisar', { type: 'salas', op: 'notify', sala: id, tipo: tipo, para: para, ancora: ancora }, 5000),
    // Quem escreveu cada chave dos mapas de topo de um canal que o manifesto põe em `recursos.salas.autoria`, da escrita mais nova para a mais antiga: `{ canal, escritas, completa }`, cada escrita com `raiz` (o nome do mapa), `chave`, `em` e `pessoa`. O portal guarda até a sala ser apagada e responde até 1000 escritas; `completa: false` diz que há mais antigas. Um canal sem autoria responde o erro `sem_autoria`.
    autoria: (id, canal) => ponte.chamar('salas.autoria', { type: 'salas', op: 'authorship', sala: id, canal: canal }, 5000),
    // De quem é cada `clientID` do Yjs que escreveu num canal que guarda histórico (`recursos.salas.historico`, ou o `documento` da tabela do portal): `{ canal, clientes, exclusoes, reenvios }`. Cada cliente tem `cliente`, `forte` (a pessoa o publicou na presença) e `pessoa`; cada exclusão, `ds` (um snapshot do Yjs em base64, com o que a pessoa apagou: `Y.decodeSnapshot(...).ds`) e `pessoa`; cada reenvio, `cliente`, `de`, `ate`, `em` e `pessoa`, um trecho daquele cliente que chegou pela conexão de outra pessoa. Quem diz é o portal, que sabe qual pessoa está em cada conexão, e o canal com histórico guarda o texto apagado: com os dois, o app desenha uma versão antiga com o nome de quem inseriu e de quem apagou cada trecho. Um canal sem histórico responde o erro `sem_historico`.
    historico: (id, canal) => ponte.chamar('salas.historico', { type: 'salas', op: 'history', sala: id, canal: canal }, 5000),
    // O bilhete que abre o WebSocket da sala por 60 s: `{ bilhete, validoAte, usuario, papel, caminho, canais, escreve, anexos }`, com `escreve` os canais em que o papel escreve. O endereço é `caminho + "/" + canal + "?bilhete=" + bilhete`, na origem do app. Sem acesso à sala (ela foi apagada, a pessoa saiu dela, ou é de outro app), a resposta é `{ bilhete: null }`. `vssh.salas.entrar` pede um bilhete novo a cada conexão; um app com provedor próprio do y-websocket o usa direto.
    bilhete: (id) => ponte.chamar('salas.bilhete', { type: 'salas', op: 'ticket', sala: id }, 5000),
    // Assina um evento deste espaço (mudaram) e devolve a função que cancela.
    ao: (evento, cb) => ponte.escutar('salas', evento, cb),
  };

  // ── apps: Um app usando outro. Quem oferece declara a capacidade em `provides` e o prefixo das rotas dela em `capacidades`; quem usa a declara em `requires`, quando não funciona sem ela, ou em `usa`, quando funciona. O shell faz o pedido como a mesma pessoa, depois de ela permitir, e o backend que responde recebe `X-Vssh-Chamador` com o id de quem chamou.
  vssh.apps = {
    // Os apps deste ambiente que oferecem `capacidade` (`nome/vN`), em `apps`, cada um `{ id, nome, icone, rotulo }`, na ordem dos ids: `icone` é o endereço do ícone no portal, e `rotulo` o que o manifesto dele declara para a capacidade, ou `null`. Nenhum app sobe e a pessoa não responde nada. Sem quem ofereça, `apps` vem vazia. Uma capacidade que este app não declara em `requires` nem em `usa` responde erro. Para `mcp/v1`, `apps` traz os que têm ferramentas para um agente, com a descrição delas em `rotulo`.
    listar: (capacidade) => ponte.chamar('apps.listar', { type: 'apps', op: 'list', capacidade: capacidade }, 5000),
    // Faz um pedido HTTP ao app que oferece `capacidade` (`nome/vN`), em `caminho`, relativo ao prefixo que ele declarou, com a consulta junto (`buscar?q=silva`). Na primeira vez que este app usa aquele, a pessoa responde se pode, e a resposta vale até ela a revogar em Configurações. Um app parado sobe antes do pedido. `opcoes` leva `metodo` (GET por padrão; POST, PUT, PATCH, DELETE), `corpo` (um objeto vai como JSON), `tipo`, o Content-Type de um corpo em texto, e `app`, o id de um dos apps que `listar` devolveu; sem `app`, o pedido vai ao primeiro. Responde `{ status, tipo, corpo }`: `corpo` é o JSON lido quando a resposta é JSON, e o texto nos outros casos. Um caminho que sai do prefixo, uma capacidade que o app não declara em `requires` nem em `usa`, um `app` que não a oferece e a recusa da pessoa respondem erro, sem pedido nenhum. Na abertura de uma conversa de `agentes/v1`, `ferramentasDe` leva até quatro ids de apps cujo servidor MCP (`contributes.mcp`) o agente também recebe: este app declara `mcp/v1` em `usa`, a pessoa responde uma vez por app, e o `ferramentas_de` da resposta traz os que ela permitiu.
    pedir: (capacidade, caminho, opcoes) => ponte.chamar('apps.pedir', { type: 'apps', op: 'request', capacidade: capacidade, caminho: caminho, opcoes: opcoes }, 600000),
    // O endereço de uma página do app que oferece `capacidade`, em `caminho` sob o prefixo dele, para este app mostrar como painel num `<iframe>` dentro da própria janela. Responde `{ url, origem }`: `url` vai no `src` do quadro, e `origem` é a da página, que o app confere em cada mensagem dela (`e.origin`, com `e.source` igual ao `contentWindow` do quadro). Os portões são os de `pedir`: a capacidade declarada, o caminho sob o prefixo e a resposta da pessoa, que vale para os dois verbos. Um app parado sobe antes da resposta. A página do painel fica fora do ambiente: o SDK dela não fala com o shell, `vssh.painel` traz a origem de quem a mostra, e ela conversa com esse app por `postMessage`, no contrato da capacidade.
    quadro: (capacidade, caminho, opcoes) => ponte.chamar('apps.quadro', { type: 'apps', op: 'frame', capacidade: capacidade, caminho: caminho, opcoes: opcoes }, 600000),
    // Este espaço não declara eventos: qualquer nome aqui é recusado.
    ao: (evento, cb) => ponte.escutar('apps', evento, cb),
  };

  // ── pessoas: As pessoas do ambiente, para compartilhar uma sala. Cada pessoa é `{ usuario, nome, login, iniciais }`, e o `usuario` é o que os verbos de `vssh.salas` recebem. O e-mail de ninguém sai daqui.
  vssh.pessoas = {
    // A pessoa que usa o app: `{ usuario, nome, login, iniciais, grupos }`, com os grupos do OIDC que o último login dela trouxe.
    eu: () => ponte.chamar('pessoas.eu', { type: 'pessoas', op: 'me' }, 5000),
    // Até 20 pessoas cujo nome ou login contém cada palavra de `texto`, sem olhar acento, em `pessoas`, e os grupos da própria pessoa que casam com `texto`, em `grupos`, cada um `{ grupo, pessoas }`.
    buscar: (texto) => ponte.chamar('pessoas.buscar', { type: 'pessoas', op: 'search', texto: texto }, 5000),
    // A pessoa dona de cada uma de até 200 `contas` do sistema no servidor do app, pela conta com que o ambiente entra nele, em `pessoas`, cada uma `{ conta, usuario, nome, login, iniciais }`. Uma conta que nenhuma pessoa tem fica de fora. Serve ao app que dá acesso a quem está num grupo do sistema: num servidor com nomes próprios, o `login` não é a conta.
    daConta: (contas) => ponte.chamar('pessoas.daConta', { type: 'pessoas', op: 'accounts', contas: contas }, 5000),
    // Este espaço não declara eventos: qualquer nome aqui é recusado.
    ao: (evento, cb) => ponte.escutar('pessoas', evento, cb),
  };

  // ── configuracoes: A seção que o app traz a Configurações do ambiente (`contributes.settings`). Um app que a declara opcional (`contributes.settingsOptIn`) a liga e desliga daqui, de dentro dele; a escolha é por usuário e acompanha a pessoa.
  vssh.configuracoes = {
    // Se a seção deste app aparece em Configurações, em `ligada`, e se ela é opcional, em `opcional`. Um app sem `settingsOptIn` lê `ligada: true` sempre.
    ligada: () => ponte.chamar('configuracoes.ligada', { type: 'settings-section', op: 'get' }, 5000),
    // Liga (`true`) ou desliga (`false`) a seção deste app em Configurações, e responde o mesmo que `ligada`. Só faz efeito num app com `settingsOptIn`; nos outros a seção existe sempre, e a resposta diz isso.
    ligar: (ligado) => ponte.chamar('configuracoes.ligar', { type: 'settings-section', op: 'set', ligado: ligado }, 5000),
    // Abre Configurações na seção deste app. Com a seção desligada, ou antes de ela ter sido carregada, abre Configurações no índice; a resposta traz em `secao` o id da seção aberta, ou `null`.
    abrir: () => ponte.chamar('configuracoes.abrir', { type: 'settings-section', op: 'open' }, 5000),
    // Este espaço não declara eventos: qualquer nome aqui é recusado.
    ao: (evento, cb) => ponte.escutar('configuracoes', evento, cb),
  };

  // ── midia: O que o app está tocando, o transporte que ele sabe fazer e o volume que o usuário deixou para ele.
  vssh.midia = {
    // O app dizendo que tem áudio, e se está tocando. É o que o põe na lista do mixer de volume: um app que toca por Web Audio não tem elemento que o shell encontre na varredura. O SDK relata sozinho a mídia e o Web Audio que ele vê; um app só chama isto por conta própria quando produz som por um caminho que o SDK não alcança.
    audio: (temAudio, tocando) => ponte.disparar('midia.audio', { type: 'audio-state', hasAudio: temAudio, playing: tocando }),
    // O que este app sabe fazer de transporte além de tocar, pausar e buscar, que o shell já faz sozinho: anterior e próximo dependem de uma fila, e a fila é do app. A central de mídia desenha só os botões declarados, e o clique volta pelo evento `acao`.
    transporte: (anterior, proximo) => ponte.disparar('midia.transporte', { type: 'media-transporte', anterior: anterior, proximo: proximo }),
    // O que está tocando, para a central de mídia. Sem isto o shell tira o nome da URL da fonte, e uma mídia montada por MSE tem um `blob:` sem nome. `capa` é uma URL de imagem relativa ao app, e só vale dentro dele. Sem título e sem capa, a decisão volta ao ambiente.
    agora: (titulo, subtitulo, capa) => ponte.disparar('midia.agora', { type: 'media-agora', titulo: titulo, subtitulo: subtitulo, capa: capa }),
    // Assina um evento deste espaço (volume, acao) e devolve a função que cancela.
    ao: (evento, cb) => ponte.escutar('midia', evento, cb),
  };

  // ── impressao: Imprimir pela tela do sistema: o app pede, e quem escolhe a impressora e confirma é o usuário.
  vssh.impressao = {
    // Abre a tela de impressão do ambiente para um arquivo do servidor, por caminho absoluto. Quem escolhe a impressora e confirma é a pessoa, com o `nome` do arquivo na tela (o do caminho, por padrão). A resposta é `true` assim que a tela abre, sem esperar a impressão.
    imprimir: (caminho, nome) => ponte.chamar('impressao.imprimir', { type: 'print', path: caminho, name: nome }, 5000),
    // Este espaço não declara eventos: qualquer nome aqui é recusado.
    ao: (evento, cb) => ponte.escutar('impressao', evento, cb),
  };

  // ── ajuda: A ajuda do app na Ajuda do ambiente. O app abre um tópico dele; o resto o SDK faz sozinho dentro do quadro: acha o controle que um passo aponta, avisa quando a pessoa faz o gesto do Passo a passo, e diz o que é o controle clicado no modo "O que é isto?". Quem desenha o holofote é o shell, sobre o retângulo que o quadro devolve.
  vssh.ajuda = {
    // Abre a Ajuda num tópico do app, pelo id dele na pasta `contributes.ajuda` (sem o argumento, o tópico de entrada), ou num tópico do ambiente com `ambiente/<id>`. A resposta é `true` quando a Ajuda abre no tópico, e `false` quando o tópico não existe.
    abrir: (topico) => ponte.chamar('ajuda.abrir', { type: 'ajuda', op: 'abrir', topico: topico }, 5000),
    // O SDK chama este verbo sozinho: o retângulo, no quadro, do controle que o evento `mostrar` pediu, de novo a cada rolagem, e `null` quando ele some.
    achou: (pedido, retangulo) => ponte.disparar('ajuda.achou', { type: 'ajuda', op: 'achou', pedido: pedido, retangulo: retangulo }),
    // O SDK chama este verbo sozinho quando a pessoa faz no controle o gesto que o evento `gesto` pediu, e o Passo a passo segue para o passo seguinte. Ele também responde assim ao evento `fazer`, com `ok` falso quando o controle não está no quadro.
    feito: (pedido, ok) => ponte.disparar('ajuda.feito', { type: 'ajuda', op: 'feito', pedido: pedido, ok: ok }),
    // O SDK chama este verbo sozinho quando o modo "O que é isto?" liga: o quadro passa a receber o clique, que ele mesmo explica.
    ouvindo: () => ponte.disparar('ajuda.ouvindo', { type: 'ajuda', op: 'ouvindo' }),
    // O SDK chama este verbo sozinho com o controle que a pessoa clicou no modo "O que é isto?": o nome que ela lê, o `data-ajuda` do primeiro ancestral que o tem, e o retângulo. O clique não chega ao app.
    isto: (nome, ajuda, retangulo) => ponte.disparar('ajuda.isto', { type: 'ajuda', op: 'isto', nome: nome, ajuda: ajuda, retangulo: retangulo }),
    // O SDK chama este verbo sozinho quando a pessoa aperta F1 dentro do quadro, e o shell abre a Ajuda da janela, como o F1 dele faz. Com `isto`, que vem do Shift+F1, o shell liga o modo "O que é isto?". A tecla não chega ao navegador, e um app que trata o F1 por conta própria (`preventDefault` no `keydown`) fica com ela.
    tecla: (isto) => ponte.disparar('ajuda.tecla', { type: 'ajuda', op: 'tecla', isto: isto }),
    // Assina um evento deste espaço (mostrar, gesto, fazer, modo) e devolve a função que cancela.
    ao: (evento, cb) => ponte.escutar('ajuda', evento, cb),
  };

  // ── aparelho: O aparelho em que a pessoa usa o ambiente, na língua das classes da Aferição: o que ele faz bem em cada experiência, contra um computador de referência, e a memória que o app pode usar nele. O app escolhe o que fazer por isso, sem medir o aparelho sozinho.
  vssh.aparelho = {
    // O perfil deste aparelho: `{ versao, classes, elos, memoriaParaOApp }`. `classes` traz `ambiente`, `desenhar`, `ler` e `video`, cada uma `acima`, `referencia`, `abaixo`, `fora` ou `nao-medido`, contra o Celeron dual-core de 4 GB de referência. `elos` traz o índice de `cpu`, `layout`, `canvas2d` e `webgl2` (`{ valor, estado }`, 100 é o Celeron, maior é melhor) e a `placa` (`{ familia, software, estado }`). `memoriaParaOApp` são os MB que o app pode ocupar neste aparelho. Antes da primeira medida, as classes e os elos saem `nao-medido`, e o evento `mudou` avisa quando a medida chega.
    perfil: () => ponte.chamar('aparelho.perfil', { type: 'aparelho', op: 'perfil' }, 5000),
    // Assina um evento deste espaço (mudou) e devolve a função que cancela.
    ao: (evento, cb) => ponte.escutar('aparelho', evento, cb),
  };

  // ── desempenho: O que o app mede no aparelho de quem usa, entregue à equipe que cuida do VSSH, para a página Desempenho do painel admin. As medidas do dia a dia (`registrar`) vão com o campo do ambiente, contadas por classe do aparelho; o resultado de uma bancada (`mandarMedida`) só sai com a confirmação da pessoa, num diálogo que o shell abre.
  vssh.desempenho = {
    // Manda o resultado de uma bancada do app, como o "Medir este aparelho" dele, ao portal, junto da descrição deste aparelho e da classe de cada experiência que o shell tem. O shell pergunta antes, num diálogo com o nome do app, e a resposta é `{ mandado: true }`, ou `{ mandado: false }` quando a pessoa não quis. A medida é um objeto de até 2000 campos, com nomes de letras, números e `_`, oito níveis no máximo e o corpo inteiro abaixo de 96 KB; o portal a guarda sem quem mandou.
    mandarMedida: (medida) => ponte.chamar('desempenho.mandarMedida', { type: 'desempenho', op: 'mandar', medida: medida }, 600000),
    // Registra uma vez de uma medida que o manifesto declara em `desempenho.medidas`: o tempo em ms, ou a fração de 0 a 1 numa medida de unidade `razao`. O shell junta as vezes com o campo do ambiente e as manda ao portal a cada minuto, com a classe do aparelho e sem quem usa; o portal aceita só o nome que o manifesto instalado declara. Um nome que o manifesto não declara, ou um valor fora da unidade, fica no console do shell. `vssh.desempenho.medir(nome)` devolve a função que encerra a medida e a registra. Os nomes que começam por `_` são da plataforma: o SDK registra sozinho, de todo app, `_tecla` e `_clique` (do gesto ao quadro seguinte pintado), `_tarefa` (cada tarefa de 50 ms ou mais do próprio app, sem as do shell e dos outros apps na mesma thread) e `_tarefa-<origem>` (o mesmo quadro longo com a origem do script mais longo dele: `quadro`, `relogio`, `evento`, `promessa`, `carga`, ou `desenho` quando o quadro é quase todo layout e pintura) e `_tarefa-escondida` (a tarefa longa que começou com a aba escondida).
    registrar: (nome, valor) => ponte.disparar('desempenho.registrar', { type: 'desempenho', op: 'registrar', nome: nome, valor: valor }),
    // Este espaço não declara eventos: qualquer nome aqui é recusado.
    ao: (evento, cb) => ponte.escutar('desempenho', evento, cb),
  };

  // ── gpu: O recurso que o sistema arbitra ao subir o app. O manifesto declara o que o app precisa em `recursos.gpu.modo`; quem decide, com o que o servidor tem, é o `vssh-app-run`, e o app pergunta o que recebeu sem conhecer `CUDA_VISIBLE_DEVICES` nem o inventário do servidor.
  vssh.gpu = {
    // O que o sistema concedeu de GPU a este app, na forma que o backend lê em `vssh.gpu.concedida()`: `{ concedida, dispositivos, motivo }`. `dispositivos` são os que o processo do app abre, cada um com `fabricante`, `driver`, `virtual`, `video` (o caminho de codificação: `nvenc`, `vaapi` ou `null`) e `renderNode`; a lista fica vazia quando nada foi concedido. `motivo` é a frase do lançador quando a resposta é não (`não declarada no manifesto`, `sem GPU utilizável: ...`, `não consegui consultar este servidor`), e `null` quando é sim. A janela e o backend leem o mesmo registro, e o gerenciador de tarefas mostra a mesma frase.
    estado: () => ponte.chamar('gpu.estado', { type: 'gpu', op: 'estado' }, 5000),
    // Este espaço não declara eventos: qualquer nome aqui é recusado.
    ao: (evento, cb) => ponte.escutar('gpu', evento, cb),
  };


  // ── O espelho das permissões de arquivo ───────────────────────────────────────────────────
  //
  // Quem decide é o shell, que confere todo verbo de disco. O espelho existe para `urlFor`, que
  // é síncrona e não tem como perguntar ao pai, e para `concedidos()`, com que um app refaz um
  // handle sem abrir seletor. O shell o alimenta no load e a cada mudança, inclusive com o que
  // foi concedido em sessões anteriores; a lista substitui a anterior, para uma revogação lá
  // apagar aqui.
  const concedidos = new Set();
  const lembrar = (p) => { if (typeof p === 'string' && p.startsWith('/')) concedidos.add(p.replace(/\/+$/, '')); };
  function adotar(caminhos) {
    if (!Array.isArray(caminhos)) return;
    concedidos.clear();
    for (const p of caminhos) lembrar(p);
  }
  const concedido = (p) => {
    const abs = String(p || '');
    if (!abs.startsWith('/') || abs.includes('..')) return false;
    for (const g of concedidos) if (abs === g || abs.startsWith(`${g}/`)) return true;
    return false;
  };

  // O serverId sai do caminho do app no portal (`/<serverId>/proxy/app/<id>/`). No cliente de
  // desktop o app mora na raiz de uma origem própria, onde esse caminho não existe e tudo vai ao
  // backend do app; ali o arquivo é pedido ao espaço `/_sdk/` da origem, que o relay leva ao
  // `/api/fs/read` do servidor da janela.
  const slugDoServidor = (location.pathname.match(/^\/([^/]+)\/proxy\/app\//) || [])[1] || '';

  /** O tipo MIME do arraste de arquivos do ambiente: caminhos absolutos, um por linha. */
  vssh.arquivos.MIME = 'application/x-vssh-files';

  /** Os caminhos que este app já pode tocar, do espelho, sem ida ao shell. */
  vssh.arquivos.concedidos = () => [...concedidos];

  /**
   * A URL HTTP do conteúdo de um arquivo, para `<img src>`, `<video>`, `<embed>` ou `fetch`.
   * Síncrona porque substitui `URL.createObjectURL(file)`, cujo retorno os apps põem direto no
   * `src`. O cookie de sessão acompanha a requisição, e a rota aceita `Range`. Fora do que foi
   * concedido a URL sai do mesmo jeito, com um aviso; quem recusa é o servidor.
   *
   * O aviso sai uma vez por página. Um visualizador que anda por uma pasta pede a URL de cada
   * vizinho, e um aviso por arquivo enterraria o resto do console.
   *
   * Numa plataforma de outra origem a função lança: o portal serve `/api/fs/read` só à origem
   * dele, e uma URL que o navegador recusa no `<img>` falharia em silêncio.
   */
  let avisouUrlFor = false;
  vssh.arquivos.urlFor = (caminho) => {
    if (deOutraOrigem) {
      throw new Error('vssh.arquivos.urlFor não serve a uma plataforma de outra origem: leia os bytes com vssh.arquivos.lerBytes.');
    }
    const abs = String(caminho || '');
    if (!avisouUrlFor && !concedido(abs)) {
      avisouUrlFor = true;
      console.warn(`[vssh] urlFor('${abs}'): caminho fora do que o usuário escolheu num seletor. `
        + 'A URL é devolvida assim mesmo, e o servidor pode recusar. Os próximos caminhos fora '
        + 'dele não avisam de novo.');
    }
    const consulta = `?path=${encodeURIComponent(abs)}`;
    return slugDoServidor ? `/${slugDoServidor}/api/fs/read${consulta}` : `/_sdk/fs/read${consulta}`;
  };

  /**
   * Acompanha as mudanças sob um caminho: `aoMudar({ caminho, encerrado })` a cada uma. Devolve
   * a função que para, e parar importa: cada assinatura segura um vigia no servidor do usuário,
   * com teto por usuário. É `vigiar` mais `ao('arquivoMudou')` mais `pararDeVigiar`, com o id do
   * vigia escolhido aqui.
   */
  vssh.arquivos.acompanhar = async (caminho, aoMudar) => {
    if (aguardando) await pronto;
    if (!noAmbiente) return () => {};
    const vigia = `v${++seq}`;
    const parar = ponte.escutar('arquivos', 'arquivoMudou', (m) => {
      if (m.vigia !== vigia) return;
      try { aoMudar({ caminho: m.caminho, encerrado: !!m.encerrado }); }
      catch (err) { console.warn('[vssh] acompanhar:', err); }
    });
    try { await vssh.arquivos.vigiar(caminho, vigia); }
    catch (err) { parar(); throw err; }
    let parado = false;
    return () => {
      if (parado) return;
      parado = true;
      parar();
      vssh.arquivos.pararDeVigiar(vigia).catch(() => {});
    };
  };

  // ── Imagem na área de transferência do sistema ────────────────────────────────────────────
  //
  // Texto e imagem vão por `navigator.clipboard`, direto no app: `write()` exige ativação do
  // usuário, e ativação não atravessa `postMessage`. O que o runtime acrescenta é o motivo da
  // recusa, porque as causas chegam todas como o mesmo `NotAllowedError`, e a diferença entre
  // elas é a diferença entre "chame de dentro do clique" e "não dá para fazer isso".
  function motivoDoClipboard(err) {
    if (err && err.name === 'NotAllowedError') {
      if (!document.hasFocus() || !(navigator.userActivation && navigator.userActivation.isActive)) return 'no-user-activation';
      return 'denied';
    }
    if (err && err.name === 'NotFoundError') return 'empty';
    return 'failed';
  }
  const semSuporte = (o) => Object.assign(new Error(`${o} indisponível`), { reason: 'unsupported' });

  /** A imagem da área de transferência do sistema como `Blob`, ou `null`. Lança com `reason`. */
  vssh.arquivos.imagemCopiada = async () => {
    if (!(navigator.clipboard && navigator.clipboard.read)) throw semSuporte('clipboard.read');
    let itens;
    try { itens = await navigator.clipboard.read(); }
    catch (err) { throw Object.assign(new Error(err.message), { reason: motivoDoClipboard(err), cause: err }); }
    for (const it of itens) {
      const tipo = it.types.find((t) => t.startsWith('image/'));
      if (tipo) return it.getType(tipo);
    }
    return null;
  };

  /** Põe uma imagem (`Blob`) na área de transferência do sistema. Lança com os mesmos `reason`. */
  vssh.arquivos.copiarImagem = async (blob) => {
    if (!(navigator.clipboard && navigator.clipboard.write)) throw semSuporte('clipboard.write');
    try {
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      return true;
    } catch (err) {
      throw Object.assign(new Error(err.message), { reason: motivoDoClipboard(err), cause: err });
    }
  };

  // ── Arraste de arquivos, nas duas direções ────────────────────────────────────────────────
  //
  // O contrato é um tipo MIME com os caminhos absolutos, um por linha, o mesmo que o gerenciador
  // de arquivos e a área de trabalho escrevem. Do ambiente para o app o iframe recebe o próprio
  // `drop` e lê o `dataTransfer`; do app para o ambiente os alvos de soltura do shell leem um
  // estado do documento dele, que um gesto nascido aqui não escreve, e é para isso que os verbos
  // `arrastar` e `terminarArraste` existem. Fora do ambiente as duas funções valem entre janelas
  // do próprio app; só o aviso ao shell não tem a quem ir.
  const caminhosDoArraste = (dt) => {
    if (!dt) return [];
    const bruto = dt.getData(vssh.arquivos.MIME) || '';
    return bruto.split('\n').map((s) => s.trim()).filter(Boolean);
  };

  /**
   * Chama `cb({ caminhos, x, y, alvo })` quando arquivos do ambiente são soltos no app. Devolve
   * a função que desliga. O `preventDefault` no `dragover` é o que faz o `drop` acontecer; sem
   * ele o gesto morre com o cursor de proibido e nada chega ao console.
   */
  vssh.arquivos.aoSoltarArquivos = (cb, { alvo = document } = {}) => {
    const nosso = (e) => [...((e.dataTransfer && e.dataTransfer.types) || [])].includes(vssh.arquivos.MIME);
    const sobre = (e) => {
      if (!nosso(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const soltou = (e) => {
      if (!nosso(e)) return;
      e.preventDefault();
      const caminhos = caminhosDoArraste(e.dataTransfer);
      if (!caminhos.length) return;
      try { cb({ caminhos, x: e.clientX, y: e.clientY, alvo: e.target }); }
      catch (err) { console.warn('[vssh] aoSoltarArquivos:', err); }
    };
    alvo.addEventListener('dragover', sobre);
    alvo.addEventListener('drop', soltou);
    return () => {
      alvo.removeEventListener('dragover', sobre);
      alvo.removeEventListener('drop', soltou);
    };
  };

  /**
   * Põe caminhos do usuário num arraste que o app inicia, de dentro do `dragstart` dele:
   *
   *     el.addEventListener('dragstart', (e) => vssh.arquivos.arrastarArquivos(e.dataTransfer, ['/home/u/a.md']));
   *
   * O fim é avisado daqui, num `dragend` de uma vez só, porque um app que esquecesse deixaria os
   * alvos do ambiente acesos para um gesto que já acabou.
   */
  vssh.arquivos.arrastarArquivos = (dataTransfer, caminhos, { efeito = 'copyMove' } = {}) => {
    const lista = (Array.isArray(caminhos) ? caminhos : [caminhos])
      .filter((p) => typeof p === 'string' && p.startsWith('/'));
    if (!lista.length) return false;
    if (dataTransfer) {
      dataTransfer.setData(vssh.arquivos.MIME, lista.join('\n'));
      dataTransfer.effectAllowed = efeito;
    }
    const fim = () => {
      document.removeEventListener('dragend', fim, true);
      vssh.arquivos.terminarArraste();
    };
    document.addEventListener('dragend', fim, true);
    vssh.arquivos.arrastar(lista);
    return true;
  };

  // ── Volume: o ambiente é o mixer ──────────────────────────────────────────────────────────
  //
  // Um vssh-app é um iframe no documento do shell, e quem faz papel de sistema operacional para
  // o áudio dele é o desktop. O app não configura nada e o slider dele funciona, por duas vias:
  // a mídia (`<audio>`, `<video>`) é multiplicada aqui dentro, para o app continuar dono do
  // volume que pediu e o ambiente virar um fator; e o Web Audio ganha um GainNode entre o app e
  // a saída, porque ali não há elemento que o shell encontre. O hook de `AudioNode.connect` tem
  // de existir antes de o app criar o contexto, e é por isso que este script vai no `<head>`.
  let ganho = 1;
  let mudo = false;
  let temWebAudio = false;
  const contextos = [];
  const limitar = (v) => Math.min(1, Math.max(0, Number(v) || 0));
  const efetivo = () => (mudo ? 0 : ganho);

  const descVolume = typeof HTMLMediaElement !== 'undefined'
    && Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
  const descMudo = typeof HTMLMediaElement !== 'undefined'
    && Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'muted');

  function adotarMidia(el) {
    if (!descVolume || !descMudo || el.__vsshAudio) return;
    let base = descVolume.get.call(el);
    let baseMudo = descMudo.get.call(el);
    const aplicar = () => {
      descVolume.set.call(el, base * efetivo());
      descMudo.set.call(el, baseMudo || mudo);
    };
    // O getter devolve o que o app pediu: um player que desenha a própria barra lendo `el.volume`
    // continua mostrando o valor dele.
    Object.defineProperty(el, 'volume', { configurable: true, get: () => base, set: (v) => { base = limitar(v); aplicar(); } });
    Object.defineProperty(el, 'muted', { configurable: true, get: () => baseMudo, set: (v) => { baseMudo = !!v; aplicar(); } });
    el.__vsshAudio = aplicar;
    aplicar();
  }

  const midiaDoDocumento = () => (typeof document !== 'undefined' && document.querySelectorAll
    ? document.querySelectorAll('audio, video') : []);

  let aplicarGanhoWebAudio = () => {};
  let webAudioInstalado = false;

  function instalarWebAudio() {
    // Idempotente: envolver `connect` duas vezes encadearia dois gains, e o volume viraria o
    // quadrado dele.
    if (webAudioInstalado || typeof AudioNode === 'undefined') return;
    webAudioInstalado = true;
    const conectar = AudioNode.prototype.connect;
    const desconectar = AudioNode.prototype.disconnect;
    const gains = new WeakMap();
    const nosso = (ctx) => {
      let g = gains.get(ctx);
      if (!g) {
        g = ctx.createGain();
        g.gain.value = efetivo();
        conectar.call(g, ctx.destination);
        gains.set(ctx, g);
        contextos.push(ctx);
      }
      return g;
    };
    const ehSaida = (d) => d && d.context && d === d.context.destination;
    AudioNode.prototype.connect = function (destino, ...resto) {
      if (ehSaida(destino)) {
        const g = nosso(destino.context);
        if (this !== g) {
          if (!temWebAudio) { temWebAudio = true; relatarAudio(); }
          return conectar.call(this, g, ...resto);
        }
      }
      return conectar.apply(this, arguments);
    };
    AudioNode.prototype.disconnect = function (destino, ...resto) {
      if (ehSaida(destino)) {
        const g = gains.get(destino.context);
        if (g && this !== g) return desconectar.call(this, g, ...resto);
      }
      return desconectar.apply(this, arguments);
    };
    aplicarGanhoWebAudio = () => {
      for (const ctx of contextos) {
        const g = gains.get(ctx);
        if (g) { try { g.gain.value = efetivo(); } catch { /* contexto fechado */ } }
      }
    };
  }

  function aplicarVolume() {
    for (const el of midiaDoDocumento()) adotarMidia(el);
    for (const el of midiaDoDocumento()) if (el.__vsshAudio) el.__vsshAudio();
    aplicarGanhoWebAudio();
  }

  // O relato é o que põe o app na lista do mixer. Um app silencioso a vida inteira não manda
  // nada, e o último envio quando o som acaba é o que apaga a linha do painel.
  let tinhaAudio = false;
  function relatarAudio() {
    if (!noAmbiente) return;
    const els = midiaDoDocumento();
    const temWA = temWebAudio && contextos.some((c) => c.state === 'running');
    const tem = els.length > 0 || temWA;
    if (!tem && !tinhaAudio) return;
    tinhaAudio = tem;
    let tocando = temWA;
    for (const el of els) if (!el.paused && !el.ended) { tocando = true; break; }
    vssh.midia.audio(tem, tocando);
  }

  function iniciarAudio() {
    instalarWebAudio();
    for (const el of midiaDoDocumento()) adotarMidia(el);
    if (typeof MutationObserver === 'function' && typeof document !== 'undefined') {
      const mo = new MutationObserver((muts) => {
        for (const m of muts || []) {
          for (const n of m.addedNodes || []) {
            if (n.nodeType !== 1) continue;
            if (n.tagName === 'AUDIO' || n.tagName === 'VIDEO') { adotarMidia(n); relatarAudio(); }
            else if (n.querySelectorAll) {
              for (const el of n.querySelectorAll('audio, video')) { adotarMidia(el); relatarAudio(); }
            }
          }
        }
      });
      const alvo = document.documentElement || document.body;
      if (alvo) mo.observe(alvo, { childList: true, subtree: true });
    }
    // Eventos de mídia não borbulham; na fase de captura o documento os vê assim mesmo.
    if (typeof document !== 'undefined' && document.addEventListener) {
      for (const ev of ['play', 'pause', 'ended', 'loadedmetadata']) document.addEventListener(ev, relatarAudio, true);
    }
    // Três segundos contra o TTL de cinco do relato no shell: um app que morre sem se despedir
    // some sozinho.
    setInterval(relatarAudio, 3000);
    relatarAudio();
  }

  /** O ganho que o ambiente aplica a este app, de 0 a 1, já com o mudo (mudo é 0). */
  vssh.midia.ganho = () => (noAmbiente ? efetivo() : 1);
  /** Se o mixer do ambiente deixou este app mudo. */
  vssh.midia.mudo = () => (noAmbiente ? mudo : false);

  // ── A aparência do ambiente ───────────────────────────────────────────────────────────────
  //
  // O usuário escolhe uma cor de destaque em Configurações, e o shell a escreve no `<html>` dele.
  // Nada disso atravessa para o documento do app. Isto reporta e não escreve: quem grava as
  // variáveis no documento do app é a biblioteca de UI, e um app com identidade própria puxa só
  // a cor. São cinco tokens, e não um derivado de outro: a fórmula dos derivados mora no shell,
  // e copiá-la seria uma segunda cópia livre para divergir.
  //
  // Na mesma origem do shell, a leitura é do documento dele. Uma página de outra origem não o
  // alcança, e recebe os tokens pela ponte: na resposta do aperto de mão e no evento
  // `app.aparencia`, que o shell manda a cada troca de cor.
  const TOKENS_DE_DESTAQUE = ['--ds-accent', '--ds-accent-h', '--ds-accent-bg', '--ds-sel', '--ds-on-accent'];

  function raizDoAmbiente() {
    try {
      if (!noAmbiente || !emQuadro) return null;
      const doc = window.parent.document;
      return (doc && doc.documentElement) || null;
    } catch {
      // Outra origem: ler `.document` já lança, e a resposta é a mesma de não haver ambiente.
      return null;
    }
  }

  // Por `getComputedStyle`, e não por `.style`: o shell só escreve o inline quando há cor gravada
  // nas preferências, e quem nunca escolheu tem o valor certo vindo da folha.
  function tokensDoAmbiente() {
    const raiz = raizDoAmbiente();
    if (!raiz) return noAmbiente && tokensRecebidos ? { ...tokensRecebidos } : null;
    try {
      const estilo = window.getComputedStyle(raiz);
      const fora = {};
      for (const nome of TOKENS_DE_DESTAQUE) {
        const valor = String(estilo.getPropertyValue(nome) || '').trim();
        if (valor) fora[nome] = valor;
      }
      return Object.keys(fora).length ? fora : null;
    } catch {
      return null;
    }
  }

  vssh.aparencia = {
    /**
     * Os tokens de destaque do ambiente, ou `null` quando não há a quem perguntar. `null` quer
     * dizer "não sobrescreva nada": os padrões já estão no CSS, onde precisam estar para a
     * página pintar certo antes de qualquer script.
     */
    tokens: () => tokensDoAmbiente(),

    /**
     * Avisa quando o usuário troca a cor, e só quando o valor muda: o shell reescreve o `style`
     * do `<html>` dele por outros motivos, e cada um acordaria o app para repintar a mesma cor.
     * Devolve a função que cancela.
     */
    aoMudar(fn) {
      const raiz = raizDoAmbiente();
      if (!raiz && (noAmbiente || aguardando)) {
        let anterior = JSON.stringify(tokensRecebidos);
        return ponte.escutar('app', 'aparencia', ({ tokens }) => {
          const serial = JSON.stringify(tokens || null);
          if (serial === anterior) return;
          anterior = serial;
          fn(tokens ? { ...tokens } : null);
        });
      }
      if (!raiz || typeof MutationObserver !== 'function') return () => {};
      let ultimo = JSON.stringify(tokensDoAmbiente());
      const mo = new MutationObserver(() => {
        const agora = tokensDoAmbiente();
        const serial = JSON.stringify(agora);
        if (serial === ultimo) return;
        ultimo = serial;
        fn(agora);
      });
      try { mo.observe(raiz, { attributes: true, attributeFilter: ['style', 'data-theme'] }); }
      catch { return () => {}; }
      // O `<html>` do shell segura os observers registrados nele, e o observer segura a função e,
      // por ela, o documento inteiro deste quadro. Sem o desligamento na saída, cada janela do app
      // que fecha deixa o documento dela na memória do shell até a pessoa recarregar a página.
      const soltar = () => mo.disconnect();
      window.addEventListener('pagehide', soltar, { once: true });
      return () => { window.removeEventListener('pagehide', soltar); mo.disconnect(); };
    },
  };

  window.vssh = vssh;

  // ── A rede de link: o que iria virar aba vira janela do ambiente ─────────────────────────
  //
  // `vssh.arquivos.abrirLink` é a porta, e pressupõe um app que pede. A maior parte do código que
  // abre link não pede: um `<a target="_blank">` de dentro de uma biblioteca, um `window.open` no
  // fundo de um framework, um ctrl+clique. Tudo isso tiraria a pessoa do ambiente, para um
  // navegador onde `http://localhost:3000` é a máquina de quem lê, e não o servidor. Fora do
  // ambiente o navegador hospedeiro é o ambiente, e nada disto é instalado.

  /**
   * A URL absoluta `http(s)` que este valor representa, ou `null`. O `null` protege a janela
   * auxiliar do editor: o VS Code abre a flutuante com `open('' | 'about:blank')` e escreve no
   * documento que voltou. Vazio, `about:`, `blob:`, `data:` e caminho relativo seguem para o
   * `open` de verdade, e a ausência de base no `new URL` é o que faz o relativo não parsear.
   */
  function urlDeAba(bruta) {
    const s = String(bruta ?? '').trim();
    if (!s) return null;
    let u;
    try { u = new URL(s); } catch { return null; }
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : null;
  }

  // Em `debug`, para a pilha dizer qual linha pediu a aba sem virar uma linha por clique.
  function desvio(origem, url) {
    if (console.debug) console.debug(`[vssh] ${origem} para o navegador do ambiente: ${url}`, new Error('rastro').stack);
  }

  // O que `window.open` devolve quando a rede pega a chamada. Um objeto, e não `null`: o
  // code-server confere o retorno e avisa "popup bloqueado" quando ele é nulo, por uma janela
  // que abriu no lugar certo.
  function tocoDeJanela() {
    return { closed: false, close() { this.closed = true; }, focus() {}, blur() {}, postMessage() {} };
  }

  const ALVOS_DE_ABA = new Set(['_blank', 'blank', '_new']);

  if (typeof window.open === 'function') noAmbienteFaca(() => {
    const abrirDeVerdade = window.open.bind(window);
    window.open = function (url, alvo, feicoes) {
      const destino = urlDeAba(url);
      if (!destino) return abrirDeVerdade(url, alvo, feicoes);
      desvio('window.open', destino);
      vssh.arquivos.abrirLink(destino).catch(() => {});
      return tocoDeJanela();
    };
  });

  // Em fase de bolha, e só o que iria para a ação padrão: o handler do app roda primeiro, e se
  // ele reivindicou o evento (`preventDefault`) a rede sai de cena. Um handler que chama só
  // `stopPropagation()` deixa a aba escapar, e é o lado certo do erro: errar para mais quebraria
  // o app.
  if (typeof document !== 'undefined' && document.addEventListener) noAmbienteFaca(() => {
    const aoClicar = (e) => {
      if (e.defaultPrevented) return;
      const meio = e.button === 1;
      if (!meio && e.button !== 0) return;
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      // `download` diz que este link vira arquivo, e não navegação.
      if (a.hasAttribute && a.hasAttribute('download')) return;
      const novaAba = ALVOS_DE_ABA.has(String(a.target || '').toLowerCase());
      if (!meio && !novaAba && !(e.ctrlKey || e.metaKey)) return;
      // Num `<a>` de SVG o `href` é um objeto, e `urlDeAba` devolve `null`: o clique segue normal.
      const destino = urlDeAba(a.href);
      if (!destino) return;
      e.preventDefault();
      desvio(meio ? 'clique do meio' : (novaAba ? 'target=_blank' : 'ctrl+clique'), destino);
      vssh.arquivos.abrirLink(destino).catch(() => {});
    };
    document.addEventListener('click', aoClicar);
    document.addEventListener('auxclick', aoClicar);
  });

  // ── O menu de contexto nativo não é do app ────────────────────────────────────────────────
  //
  // O botão direito dentro de um vssh-app abriria a caixa do navegador ("Voltar", "Recarregar",
  // "Inspecionar"): um menu de outro programa, sobre uma página e um iframe. O menu que um app
  // oferece é `vssh.dialogos.menuDeContexto`, e enquanto ele não o chama, silêncio é melhor. A
  // exceção é o que for editável, onde a caixa nativa é a única forma de recortar, copiar e colar
  // com o mouse e de chegar à correção ortográfica; no cliente de desktop, ela é o menu de reserva
  // do cliente (`vssh-electron/menu-nativo.js`). Um app que quer a caixa nativa num elemento chama
  // `stopPropagation()` nele.
  //
  // Um app que desenha o próprio menu num campo editável o pede por `vssh.dialogos.menuDoEvento`,
  // e não perde a correção: no cliente de desktop o evento passa sem cancelar, o Chromium entrega a
  // palavra errada ao cliente, e o shell põe as sugestões na frente do menu do app. O shell avisa
  // no load da janela (`spelling-menu`) quando sabe fazer isso; sem o aviso, e na web, o auxiliar
  // cancela o evento, e a correção fica no Shift com o botão direito, que devolve a caixa nativa.
  let ortografiaNoMenu = false;
  const CAMPOS_DE_TEXTO = new Set(['text', 'search', 'url', 'email', 'tel', '']);
  const editavel = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    const texto = tag === 'TEXTAREA' || (tag === 'INPUT' && CAMPOS_DE_TEXTO.has(String(el.getAttribute('type') || '').toLowerCase()));
    return texto && !el.readOnly && !el.disabled;
  };

  /**
   * O menu do ambiente para o `contextmenu` que o app recebeu, com a correção ortográfica do clique
   * na frente quando ele cai num campo editável. O auxiliar decide se o evento é cancelado, e por
   * isso o app o chama de dentro do ouvinte, sem `preventDefault()` antes. Responde como
   * `menuDeContexto`: o `id` escolhido, ou `null`, também quando a pessoa escolheu uma sugestão.
   */
  vssh.dialogos.menuDoEvento = (evento, itens) => {
    const comOrtografia = noAmbiente && ortografiaNoMenu && editavel(evento && evento.target);
    if (!comOrtografia && evento && typeof evento.preventDefault === 'function') evento.preventDefault();
    const x = Number(evento && evento.clientX) || 0;
    const y = Number(evento && evento.clientY) || 0;
    return vssh.dialogos.menuDeContexto(x, y, itens, comOrtografia || undefined);
  };

  if (typeof document !== 'undefined' && document.addEventListener) noAmbienteFaca(() => {
    const EDITAVEL = 'input, textarea, [contenteditable=""], [contenteditable="true"]';
    document.addEventListener('contextmenu', (e) => {
      if (e.defaultPrevented) return;
      let editavel = false;
      try { editavel = !!(e.target && e.target.closest && e.target.closest(EDITAVEL)); } catch { /* alvo sem closest */ }
      if (editavel) return;
      e.preventDefault();
    });
  });

  // ── O campo dentro do quadro do app ───────────────────────────────────────────────────────
  //
  // O shell mede as teclas, os cliques e os quadros longos do documento dele, e a janela de um app
  // é um quadro que esses ouvintes não alcançam: uma tecla presa um segundo atrás da prévia de um
  // editor não apareceria em medida nenhuma. O SDK mede três coisas aqui dentro, sem o app declarar
  // nada, e as manda pela ponte com os nomes da plataforma, que o portal aceita de todo app
  // instalado e que um manifesto não pode usar (começam por `_`):
  //
  //   _tecla   do instante em que o navegador criou o keydown ao quadro seguinte pintado: a espera
  //            atrás de uma tarefa longa entra na conta, como a pessoa a sente
  //   _clique  o mesmo, do pointerdown
  //   _tarefa  cada tarefa de 50 ms ou mais do app, pelo Long Tasks: só as de `name` `self`. O
  //            Chrome entrega a entrada a todo documento da mesma thread, e num quadro da mesma
  //            origem do shell a tarefa do shell e a de cada outro app aberto chegariam como desta
  //   _tarefa-<origem>  o mesmo quadro longo, pelo Long Animation Frames, com a origem dele: o
  //            script mais longo do quadro diz de onde ele veio (`origemDoQuadroLongo`)
  //   _tarefa-escondida  a tarefa longa que começou com a aba escondida, também contada em
  //            `_tarefa`. Ninguém a sente na hora, e o Chrome não relata o quadro longo dela, que
  //            não pinta; ela gasta CPU e bateria de um aparelho que ninguém está olhando
  //
  // Num quadro da mesma origem do shell, o Long Animation Frames se divide: o quadro longo que
  // termina em desenho chega só ao documento de cima, e o que não desenha (um temporizador, uma
  // mensagem, uma promessa) chega só ao do app. O SDK registra os que vê aqui, e o campo do shell
  // registra os outros pela URL do script (`CampoDoAparelho`); cada quadro conta uma vez. Na origem
  // própria do cliente de desktop todos chegam aqui. A entrada `self` do Long Tasks chega ao quadro
  // nos dois casos, e por isso a `_tarefa` continua dele.
  //
  // Nada roda parado: cada medida começa num gesto da pessoa ou numa tarefa que o navegador já
  // relatou.
  if (typeof document !== 'undefined' && document.addEventListener) noAmbienteFaca(() => {
    const mandar = (nome, ms) => {
      try { vssh.desempenho.registrar(nome, ms); } catch { /* um shell sem o verbo: a vez se perde */ }
    };
    const ateOQuadro = (nome) => (e) => {
      const t0 = e.timeStamp;
      requestAnimationFrame(() => setTimeout(() => mandar(nome, performance.now() - t0), 0));
    };
    document.addEventListener('keydown', ateOQuadro('_tecla'), { capture: true, passive: true });
    document.addEventListener('pointerdown', ateOQuadro('_clique'), { capture: true, passive: true });
    const Observador = window.PerformanceObserver;
    const tipos = (Observador && Observador.supportedEntryTypes) || [];
    // Desde quando a aba está escondida, no relógio das tarefas, ou `null` com ela à vista.
    let escondidaDesde = document.visibilityState === 'hidden' ? 0 : null;
    document.addEventListener('visibilitychange', () => {
      escondidaDesde = document.visibilityState === 'hidden' ? performance.now() : null;
    });
    if (tipos.includes('longtask')) {
      new Observador((lista) => {
        for (const t of lista.getEntries()) {
          if (t.name !== 'self') continue;
          mandar('_tarefa', t.duration);
          if (escondidaDesde !== null && t.startTime >= escondidaDesde) mandar('_tarefa-escondida', t.duration);
        }
      }).observe({ type: 'longtask' });
    }
    if (tipos.includes('long-animation-frame')) {
      new Observador((lista) => {
        for (const q of lista.getEntries()) mandar(`_tarefa-${origemDoQuadroLongo(q.duration, q.scripts || [])}`, q.duration);
      }).observe({ type: 'long-animation-frame' });
    }
  });

  /**
   * De onde veio um quadro longo, pelo script mais longo dele: `quadro` (um
   * `requestAnimationFrame`, o laço de desenho), `relogio` (um temporizador ou um
   * `requestIdleCallback`), `evento` (um ouvinte: WebSocket, mensagem, tecla), `promessa`, `carga`
   * (um script ou módulo carregando), ou `desenho` quando os scripts somam menos da metade do quadro
   * e o resto é estilo, layout e pintura. O campo do shell usa a mesma régua.
   */
  function origemDoQuadroLongo(duracao, scripts) {
    let maior = null;
    let soma = 0;
    for (const s of scripts) {
      soma += s.duration;
      if (!maior || s.duration > maior.duration) maior = s;
    }
    if (!maior || soma < duracao / 2) return 'desenho';
    if (maior.invokerType === 'user-callback') return /^FrameRequestCallback/.test(maior.invoker) ? 'quadro' : 'relogio';
    if (maior.invokerType === 'event-listener') return 'evento';
    if (maior.invokerType === 'resolve-promise' || maior.invokerType === 'reject-promise') return 'promessa';
    return 'carga';
  }

  // ── A medida de um app ────────────────────────────────────────────────────────────────────

  /**
   * Começa uma medida de tempo e devolve a função que a encerra e a registra pelo
   * `desempenho.registrar`, com o nome que o manifesto declara. Chamar a função de novo não
   * registra outra vez, e por isso ela pode ir no `finally` e no caminho feliz ao mesmo tempo.
   */
  vssh.desempenho.medir = (nome) => {
    const inicio = performance.now();
    let feita = false;
    return () => {
      if (feita) return;
      feita = true;
      vssh.desempenho.registrar(nome, performance.now() - inicio);
    };
  };

  // ── As cenas da bancada de um app ─────────────────────────────────────────────────────────
  //
  // Uma cena é código do app (`bancada/cenas.mjs`): monta o que mede, faz o gesto pelo próprio
  // código da janela e devolve os números. A janela registra a lista uma vez, e a mesma lista roda
  // em três lugares, que por isso dão o mesmo número: no "Medir este aparelho" do app
  // (`rodarCenas`), no laboratório do vssh-sdk (`vssh-bancada`), que a pede pelo quadro de bancada
  // com a mensagem `bancada-rodar`, e no aparelho de referência a cada versão.
  //
  // A cena recebe `{ sinal, quadro, sossegar }`: o sinal que a interrompe, o `quadro()` que resolve
  // no `requestAnimationFrame` seguinte e o `sossegar()` que espera a janela ficar sem tarefa longa
  // antes de medir. Uma medida devolve um número por rodada (o laboratório compara a mediana das
  // rodadas) ou uma lista de amostras (ele compara o p95 das amostras de todas as rodadas juntas). A
  // cena que não cabe no aparelho devolve `{ pulada: '<motivo>' }`.
  const ID_DE_CENA = /^[a-z0-9][a-z0-9-]{0,39}$/;
  const UNIDADES_DE_CENA = ['ms', 'razao', 'contagem'];
  let cenasDoApp = [];

  function conferirCena(c, vistos) {
    const onde = `vssh.desempenho.cenas: a cena ${c && c.id ? `'${c.id}'` : 'sem id'}`;
    if (!c || typeof c !== 'object' || !ID_DE_CENA.test(String(c.id))) throw new Error(`${onde} precisa de um id de letras minúsculas, números e '-'`);
    if (vistos.has(c.id)) throw new Error(`${onde} aparece duas vezes`);
    vistos.add(c.id);
    if (typeof c.nome !== 'string' || !c.nome.trim()) throw new Error(`${onde} precisa de um nome`);
    if (typeof c.rodar !== 'function') throw new Error(`${onde} precisa da função rodar`);
    if (!c.medidas || typeof c.medidas !== 'object' || !Object.keys(c.medidas).length) throw new Error(`${onde} não declara medidas`);
    for (const [chave, m] of Object.entries(c.medidas)) {
      if (!m || !UNIDADES_DE_CENA.includes(m.unidade)) throw new Error(`${onde}: a medida '${chave}' tem unidade ${UNIDADES_DE_CENA.join(', ')}`);
    }
  }

  /** Registra as cenas do app; a lista nova substitui a anterior. */
  vssh.desempenho.cenas = (lista) => {
    if (!Array.isArray(lista)) throw new Error('vssh.desempenho.cenas recebe uma lista de cenas');
    const vistos = new Set();
    for (const c of lista) conferirCena(c, vistos);
    cenasDoApp = lista.slice();
  };

  const valorDaMedida = (v) => {
    if (Array.isArray(v)) return v.length && v.every(Number.isFinite) ? { amostras: v } : null;
    return Number.isFinite(v) ? { valor: v } : null;
  };

  /**
   * Roda as cenas registradas, na ordem da lista, ou só as de `ids`. `aoProgredir` recebe
   * `{ feitas, total, cena }` antes de cada uma, e `sinal` interrompe entre uma e outra. Devolve
   * `{ versao: 1, cenas: [{ id, nome, medidas }] }`, com cada medida como foi declarada e o `valor`
   * ou as `amostras` da rodada; a que a cena não devolveu sai com `faltou: true`.
   */
  /**
   * Espera a janela sossegar: `ms` inteiros sem tarefa longa na thread da página, com teto de
   * `teto` ms. O que o gesto anterior de uma cena deixou para depois (uma rolagem até o cursor, as
   * imagens que chegam, uma compilação) cairia na medida seguinte, e um tempo fixo não sabe quanto
   * isso leva num aparelho lento: o preparo da cena viraria medida.
   */
  async function sossegar({ ms = 1000, teto = 20000 } = {}) {
    const Observador = window.PerformanceObserver;
    if (!Observador || !(Observador.supportedEntryTypes || []).includes('longtask')) {
      await new Promise((ok) => setTimeout(ok, ms));
      return;
    }
    let ultima = performance.now();
    const obs = new Observador((lista) => {
      for (const t of lista.getEntries()) ultima = Math.max(ultima, t.startTime + t.duration);
    });
    obs.observe({ type: 'longtask' });
    const fim = performance.now() + teto;
    try {
      while (performance.now() - ultima < ms && performance.now() < fim) await new Promise((ok) => setTimeout(ok, 100));
    } finally {
      obs.disconnect();
    }
  }

  vssh.desempenho.rodarCenas = async ({ ids = null, aoProgredir = null, sinal = null } = {}) => {
    const escolhidas = Array.isArray(ids) ? cenasDoApp.filter((c) => ids.includes(c.id)) : cenasDoApp;
    const quadro = () => new Promise((ok) => requestAnimationFrame(ok));
    const cenas = [];
    for (const [i, c] of escolhidas.entries()) {
      if (sinal && sinal.aborted) throw new Error('as cenas foram interrompidas');
      if (aoProgredir) aoProgredir({ feitas: i, total: escolhidas.length, cena: c.id });
      const r = (await c.rodar({ sinal, quadro, sossegar })) || {};
      if (typeof r.pulada === 'string') { cenas.push({ id: c.id, nome: c.nome, pulada: r.pulada }); continue; }
      const medidas = {};
      for (const [chave, m] of Object.entries(c.medidas)) medidas[chave] = { ...m, ...(valorDaMedida(r[chave]) || { faltou: true }) };
      cenas.push({ id: c.id, nome: c.nome, medidas });
    }
    if (aoProgredir) aoProgredir({ feitas: escolhidas.length, total: escolhidas.length, cena: null });
    return { versao: 1, cenas };
  };

  // O laboratório pede as cenas pelo quadro de bancada, no papel do shell, e recebe o progresso e
  // o resultado pelo mesmo caminho.
  function bancadaRodar(m) {
    const responder = (extra) => aoShell({ vsshApp: true, type: 'bancada', pedido: m.pedido, ...extra });
    vssh.desempenho.rodarCenas({
      ids: Array.isArray(m.ids) ? m.ids : null,
      aoProgredir: (p) => responder({ op: 'progresso', ...p }),
    }).then(
      (resultado) => responder({ op: 'resultado', resultado }),
      (err) => responder({ op: 'resultado', erro: String((err && err.message) || err) }),
    );
  }

  // ── As salas de edição: o provedor do Yjs ─────────────────────────────────────────────────
  //
  // `vssh.salas.entrar(id, { Y, awarenessProtocol })` liga o Y.Doc do app à sala, pelo protocolo
  // do y-websocket, que o portal fala. O SDK não carrega Yjs: o app entrega o `Y` e o módulo
  // `y-protocols/awareness` que ele mesmo usa, e duas cópias do Yjs na mesma página brigariam
  // pelos tipos. O que o protocolo pede além disso é o varuint do lib0, escrito aqui.
  //
  // Cada conexão abre com um bilhete novo, porque o bilhete vale 60 s. Uma queda reconecta sozinha,
  // com espera crescente até 30 s e na hora em que a rede volta; os fechamentos 4403 (a pessoa saiu
  // da sala) e 4410 (a sala foi apagada) encerram, e o bilhete `null` também. Enquanto está fora,
  // o documento continua editável, e a volta junta tudo: o passo 1 do portal pede o que falta,
  // e o CRDT junta sem conflito.
  //
  // A cópia no IndexedDB guarda o que foi escrito longe do portal para além de um recarregar da
  // página. A chave leva a pessoa (`<usuario>|<sala>/<canal>|<conexão>`), e a cópia só é procurada depois
  // que um bilhete diz quem está na página: na web todo app divide a origem do portal, e num
  // computador de laboratório a próxima pessoa na mesma sala abriria o rascunho da anterior. Com
  // a pessoa na chave, cada uma acha só a sua, e a da outra espera intacta a volta da dona.
  //
  // Cada conexão grava uma cópia só dela, porque a mesma pessoa pode ter a sala em duas janelas: com
  // uma cópia para as duas, a última a gravar apagaria o que a outra escreveu longe do portal. Quem
  // abre a sala junta as cópias que acha numa só, dentro de uma transação.
  const SALA_SYNC = 0;
  const SALA_PRESENCA = 1;
  const PASSO_1 = 0;
  const PASSO_2 = 1;
  const ATUALIZACAO = 2;
  const FECHAMENTOS_FINAIS = { 4403: 'sem-acesso', 4410: 'apagada' };

  const varuint = (n) => {
    const out = [];
    while (n > 0x7f) { out.push((n & 0x7f) | 0x80); n = Math.floor(n / 128); }
    out.push(n);
    return Uint8Array.from(out);
  };

  /** Uma mensagem do protocolo: cada número vira varuint, e cada `Uint8Array` vai com o tamanho. */
  function mensagemDaSala(...partes) {
    const pedacos = [];
    for (const p of partes) {
      if (p instanceof Uint8Array) pedacos.push(varuint(p.length), p);
      else pedacos.push(varuint(p));
    }
    const out = new Uint8Array(pedacos.reduce((n, p) => n + p.length, 0));
    let i = 0;
    for (const p of pedacos) { out.set(p, i); i += p.length; }
    return out;
  }

  function leitorDaSala(bytes) {
    let pos = 0;
    const numero = () => {
      let n = 0;
      let mult = 1;
      for (;;) {
        if (pos >= bytes.length) throw new Error('mensagem da sala truncada');
        const b = bytes[pos++];
        n += (b & 0x7f) * mult;
        if (b < 0x80) return n;
        mult *= 128;
      }
    };
    const bytesComTamanho = () => {
      const tamanho = numero();
      if (pos + tamanho > bytes.length) throw new Error('mensagem da sala truncada');
      pos += tamanho;
      return bytes.subarray(pos - tamanho, pos);
    };
    return { numero, bytesComTamanho };
  }

  // A cópia local, uma por sala e canal. Um IndexedDB que não abre (janela anônima, cota) deixa
  // a sala sem cópia, e nada além disso.
  let _bancoDasSalas = null;
  function bancoDasSalas() {
    if (!_bancoDasSalas) {
      _bancoDasSalas = new Promise((resolve) => {
        try {
          const pedido = window.indexedDB.open('vssh-salas', 1);
          pedido.onupgradeneeded = () => pedido.result.createObjectStore('copias');
          pedido.onsuccess = () => resolve(pedido.result);
          pedido.onerror = () => resolve(null);
        } catch { resolve(null); }
      });
    }
    return _bancoDasSalas;
  }
  async function naCopia(operar) {
    const banco = await bancoDasSalas();
    if (!banco) return;
    await new Promise((resolve) => {
      try {
        const transacao = banco.transaction('copias', 'readwrite');
        transacao.oncomplete = transacao.onabort = resolve;
        operar(transacao.objectStore('copias'));
      } catch { resolve(); }
    });
  }

  /**
   * Liga o Y.Doc do app à sala `id` e devolve a conexão:
   *
   *   doc          o Y.Doc (o de `opcoes.doc`, ou um novo)
   *   presenca     o Awareness da sala, quando o app passou `awarenessProtocol` ou `presenca`
   *   estado       'conectando', 'sincronizado', 'fora', 'sem-acesso', 'apagada' ou 'saiu'
   *   papel        o papel na sala, depois do primeiro bilhete: 'dona', um dos papéis do portal
   *                ('editar', 'comentar', 'ver') ou um dos que o manifesto do app declara
   *   canais       os canais da sala, depois do primeiro bilhete
   *   podeEscrever se o papel escreve neste canal; o portal descarta a escrita de quem não escreve
   *   podeEscreverEm(c) o mesmo para o canal `c` da sala, como o bilhete diz
   *   sincronizado uma promessa que resolve no primeiro passo 2 do portal
   *   aoMudar(cb)  `cb({ estado, papel })` a cada mudança; devolve a função que cancela
   *   sair()       fecha a conexão e grava a cópia local
   *
   * `opcoes.canal` é um canal da sala (`documento`, o padrão, ou `comentarios` na tabela do portal),
   * e `opcoes.guardarLocal: false` desliga a cópia no IndexedDB.
   */
  vssh.salas.entrar = (id, opcoes = {}) => {
    const { Y } = opcoes;
    if (!Y || typeof Y.applyUpdate !== 'function') throw new Error('vssh.salas.entrar precisa do Y do app: entrar(id, { Y })');
    if (!noAmbiente) throw new Error('fora do ambiente VSSH: salas');
    const canal = opcoes.canal || 'documento';
    const doc = opcoes.doc || new Y.Doc();
    const protocolo = opcoes.awarenessProtocol || null;
    const criouPresenca = !opcoes.presenca && !!protocolo;
    const presenca = opcoes.presenca || (protocolo ? new protocolo.Awareness(doc) : null);
    if (presenca && !protocolo) throw new Error('vssh.salas.entrar: com `presenca`, passe também `awarenessProtocol`');
    const guardarLocal = opcoes.guardarLocal !== false;
    const DA_SALA = { sala: id };

    let ws = null;
    let dono = null;
    const copias = () => `${dono}|${id}/${canal}`;
    const minha = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const chave = () => `${copias()}|${minha}`;
    // A cópia sem conexão no nome é a de uma página com um SDK de antes.
    const todas = () => [copias(), IDBKeyRange.bound(`${copias()}|`, `${copias()}|\uffff`)];
    let timerVolta = null;
    let timerCopia = null;
    let tentativas = 0;
    let resolverSincronizado;
    const sincronizado = new Promise((r) => { resolverSincronizado = r; });
    const ouvintes = new Set();
    let escreve = [];

    const conexao = {
      doc, presenca, canal, estado: 'conectando', papel: null, canais: [], podeEscrever: false, sincronizado,
      podeEscreverEm: (c) => escreve.includes(c),
      aoMudar(cb) { ouvintes.add(cb); return () => ouvintes.delete(cb); },
      sair,
    };
    const final = () => ['sem-acesso', 'apagada', 'saiu'].includes(conexao.estado);
    // Sem acesso, a cópia local sai e não volta: o documento segue com o app, e só com ele.
    const semCopia = () => !guardarLocal || !dono || conexao.estado === 'sem-acesso' || conexao.estado === 'apagada';

    function mudar(estado, papel = conexao.papel) {
      if (estado === conexao.estado && papel === conexao.papel) return;
      conexao.estado = estado;
      conexao.papel = papel;
      conexao.podeEscrever = escreve.includes(canal);
      for (const cb of [...ouvintes]) {
        try { cb({ estado, papel }); } catch (err) { console.warn('[vssh] salas.aoMudar:', err); }
      }
    }

    const enviar = (bytes) => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(bytes); };

    function guardarDepois() {
      if (semCopia() || timerCopia) return;
      timerCopia = setTimeout(guardarAgora, 400);
    }
    function guardarAgora() {
      clearTimeout(timerCopia);
      timerCopia = null;
      if (semCopia()) return Promise.resolve();
      const copia = { estado: Y.encodeStateAsUpdate(doc) };
      return naCopia((loja) => loja.put(copia, chave()));
    }

    // Junta ao documento as cópias desta sala e deixa uma só, a desta conexão. A janela que ainda
    // está aberta em outra parte grava a dela de novo na edição seguinte.
    function juntarCopias() {
      return naCopia((loja) => {
        const [antiga, faixa] = todas();
        const lidas = [];
        const ler = (pedido) => {
          pedido.onsuccess = () => {
            const cursor = pedido.result;
            if (cursor) { lidas.push([cursor.primaryKey, cursor.value]); cursor.continue(); return; }
            if (pedido !== porUltimo) return;
            const juntas = [];
            for (const [k, copia] of lidas) {
              try { Y.applyUpdate(doc, copia.estado, DA_SALA); juntas.push(k); } catch (err) { console.warn(`[vssh] cópia local da sala ${id}:`, err); }
            }
            if (!juntas.length) return;
            loja.put({ estado: Y.encodeStateAsUpdate(doc) }, chave());
            for (const k of juntas) loja.delete(k);
          };
        };
        ler(loja.openCursor(antiga));
        const porUltimo = loja.openCursor(faixa);
        ler(porUltimo);
      });
    }

    // A última edição antes de a página fechar ainda não foi gravada: o prazo de 400 ms é para
    // não gravar a cada tecla.
    const aoEsconder = () => { guardarAgora(); };
    window.addEventListener('pagehide', aoEsconder);

    const aoMudarDoc = (atualizacao, origem) => {
      if (origem !== DA_SALA) enviar(mensagemDaSala(SALA_SYNC, ATUALIZACAO, atualizacao));
      guardarDepois();
    };
    doc.on('update', aoMudarDoc);

    const aoMudarPresenca = ({ added, updated, removed }, origem) => {
      if (origem === DA_SALA) return;
      enviar(mensagemDaSala(SALA_PRESENCA, protocolo.encodeAwarenessUpdate(presenca, added.concat(updated, removed))));
    };
    if (presenca) presenca.on('update', aoMudarPresenca);

    function aoReceber(dados) {
      try {
        const l = leitorDaSala(new Uint8Array(dados));
        const tipo = l.numero();
        if (tipo === SALA_SYNC) {
          const passo = l.numero();
          const corpo = l.bytesComTamanho();
          if (passo === PASSO_1) {
            enviar(mensagemDaSala(SALA_SYNC, PASSO_2, Y.encodeStateAsUpdate(doc, corpo)));
          } else {
            Y.applyUpdate(doc, corpo, DA_SALA);
            if (passo === PASSO_2) { mudar('sincronizado'); resolverSincronizado(conexao); }
          }
        } else if (tipo === SALA_PRESENCA && presenca) {
          protocolo.applyAwarenessUpdate(presenca, l.bytesComTamanho(), DA_SALA);
        }
      } catch (err) {
        console.warn(`[vssh] mensagem da sala ${id}:`, err);
      }
    }

    // A presença de quem está do outro lado fica velha quando a conexão cai: sai da lista, e a
    // volta a traz de novo.
    //
    // A nossa precisa de um relógio maior na volta. Quando a conexão cai, o portal remove o estado
    // desta página com o relógio `N + 1`, e as outras pessoas guardam o mesmo; um reenvio com o `N`
    // de antes seria descartado, e a presença só voltaria na renovação do Awareness, até 15 s
    // depois. Um passo na queda e outro na volta levam a `N + 2`.
    function avancarRelogio() {
      if (presenca && presenca.getLocalState() !== null) presenca.setLocalState(presenca.getLocalState());
    }
    function esquecerOutros() {
      if (!presenca) return;
      const outros = [...presenca.getStates().keys()].filter((c) => c !== doc.clientID);
      if (outros.length) protocolo.removeAwarenessStates(presenca, outros, DA_SALA);
    }

    async function encerrar(estado) {
      clearTimeout(timerVolta);
      timerVolta = null;
      window.removeEventListener('online', voltarJa);
      esquecerOutros();
      if (estado !== 'saiu') escreve = [];
      mudar(estado, estado === 'saiu' ? conexao.papel : null);
      if (estado !== 'saiu' && guardarLocal && dono) await naCopia((loja) => { for (const k of todas()) loja.delete(k); });
    }

    function agendarVolta() {
      if (final() || timerVolta) return;
      const espera = Math.min(30000, 500 * 2 ** tentativas) * (0.8 + Math.random() * 0.4);
      tentativas++;
      timerVolta = setTimeout(() => { timerVolta = null; conectar(); }, espera);
    }
    function voltarJa() {
      if (final() || ws) return;
      clearTimeout(timerVolta);
      timerVolta = null;
      conectar();
    }
    window.addEventListener('online', voltarJa);

    // Um pedido por vez: o `online` que chega com o bilhete a caminho abriria um segundo socket, e o
    // primeiro ficaria na sala depois do `sair()`.
    let pedindo = false;
    async function conectar() {
      if (final() || ws || pedindo) return;
      if (conexao.estado !== 'fora') mudar('conectando');
      let b;
      pedindo = true;
      try {
        b = await vssh.salas.bilhete(id);
        if (dono === null && b && b.bilhete && b.usuario && !final()) {
          dono = String(b.usuario);
          if (guardarLocal) await juntarCopias();
        }
      } catch {
        mudar('fora');
        agendarVolta();
        return;
      } finally {
        pedindo = false;
      }
      if (final()) return;
      if (!b || !b.bilhete) { await encerrar('sem-acesso'); return; }
      escreve = Array.isArray(b.escreve) ? b.escreve : [];
      conexao.canais = Array.isArray(b.canais) ? b.canais : [];
      conexao.podeEscrever = escreve.includes(canal);
      mudar(conexao.estado, b.papel);
      if (final()) return;
      // Na web o app divide a origem com o portal, e a sala é o `caminho` do bilhete. No cliente de
      // desktop a origem é do app, onde todo upgrade vai ao backend dele, e o relay leva o espaço
      // `/_sdk/sala/` ao portal, como leva o `/_sdk/` do HTTP.
      const caminho = slugDoServidor ? b.caminho : b.caminho.replace(/^\/ws\/sala\//, '/_sdk/sala/');
      const base = location.origin.replace(/^http/, 'ws');
      const socket = new WebSocket(`${base}${caminho}/${canal}?bilhete=${encodeURIComponent(b.bilhete)}`);
      socket.binaryType = 'arraybuffer';
      ws = socket;
      socket.onopen = () => {
        tentativas = 0;
        enviar(mensagemDaSala(SALA_SYNC, PASSO_1, Y.encodeStateVector(doc)));
        // O `update` do Awareness leva o estado ao portal, pelo `aoMudarPresenca`.
        avancarRelogio();
      };
      socket.onmessage = (e) => aoReceber(e.data);
      socket.onclose = (e) => {
        if (ws !== socket) return;
        ws = null;
        if (final()) return;
        esquecerOutros();
        avancarRelogio();
        const motivo = FECHAMENTOS_FINAIS[e.code];
        if (motivo) { encerrar(motivo); return; }
        mudar('fora');
        agendarVolta();
      };
    }

    let largou = false;
    async function sair() {
      if (largou) return;
      largou = true;
      if (!final()) await encerrar('saiu');
      const socket = ws;
      ws = null;
      if (socket) socket.close(1000);
      doc.off('update', aoMudarDoc);
      window.removeEventListener('pagehide', aoEsconder);
      if (presenca) presenca.off('update', aoMudarPresenca);
      if (criouPresenca) presenca.destroy();
      await guardarAgora();
    }

    conectar();
    return conexao;
  };

  // ── A Ajuda dentro do quadro, sem o app pedir ─────────────────────────────────────────────
  //
  // O shell não enxerga o documento do app, e pede por evento o que precisa: o retângulo de um
  // controle que um passo aponta (`ajuda-mostrar`), o aviso do gesto do Passo a passo nele
  // (`ajuda-gesto`), e o controle clicado no modo "O que é isto?" (`ajuda-modo`). O controle se acha
  // pelo seletor do `alvos.json` da ajuda do app (o `[data-ajuda="…"]` é a âncora estável) ou pelo
  // nome que a pessoa lê. Quem desenha o holofote é o shell, sobre o retângulo que sai daqui; o
  // retângulo vai de novo a cada rolagem e mudança de tamanho, e `null` quando o controle some.
  const COM_NOME = 'button, a[href], input, select, textarea, summary, label, [role], [aria-label], [title], [data-ajuda]';
  const visivelNoQuadro = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
  const nomeNoQuadro = (el) => String(el.getAttribute('aria-label') || el.getAttribute('title')
    || el.getAttribute('placeholder') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  function acharNoQuadro(alvo) {
    if (!alvo || typeof alvo !== 'object' || typeof document === 'undefined') return null;
    if (typeof alvo.seletor === 'string' && alvo.seletor) {
      try { return [...document.querySelectorAll(alvo.seletor)].find(visivelNoQuadro) || null; } catch { return null; }
    }
    const nome = typeof alvo.nome === 'string' ? alvo.nome.trim() : '';
    if (!nome) return null;
    return [...document.querySelectorAll(COM_NOME)].find((el) => visivelNoQuadro(el) && nomeNoQuadro(el) === nome) || null;
  }
  const retanguloDe = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

  const mostrados = new Map();   // pedido → { alvo, el, desfazer }
  function ajudaMostrar(m) {
    const anterior = mostrados.get(m.pedido);
    if (anterior) { anterior.desfazer(); mostrados.delete(m.pedido); }
    if (!m.alvo) return;
    const estado = { alvo: m.alvo, el: null, quadro: 0 };
    const medir = () => {
      estado.quadro = 0;
      const el = acharNoQuadro(estado.alvo);
      if (el && el !== estado.el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (!el && !estado.el) return;
      estado.el = el;
      disparar('ajuda.achou', { type: 'ajuda', op: 'achou', pedido: m.pedido, retangulo: el ? retanguloDe(el) : null });
    };
    const agendar = () => { if (!estado.quadro && typeof requestAnimationFrame === 'function') estado.quadro = requestAnimationFrame(medir); };
    // O controle pode não estar na tela ainda (a lista carregando, o painel abrindo): a procura
    // segue por meio segundo a cada vez, até o shell desistir do pedido.
    const procura = setInterval(() => { if (!visivelNoQuadro(estado.el)) medir(); }, 500);
    window.addEventListener('scroll', agendar, true);
    window.addEventListener('resize', agendar);
    estado.desfazer = () => {
      clearInterval(procura);
      window.removeEventListener('scroll', agendar, true);
      window.removeEventListener('resize', agendar);
    };
    mostrados.set(m.pedido, estado);
    medir();
  }

  const gestos = new Map();   // pedido → desfazer
  function ajudaGesto(m) {
    gestos.get(m.pedido)?.();
    gestos.delete(m.pedido);
    if (!m.alvo || !m.tipo) return;
    const ouvinte = (e) => {
      if (m.tipo === 'keydown' && m.tecla && e.key !== String(m.tecla).split('+').pop()) return;
      const el = acharNoQuadro(m.alvo);
      if (!el || !(el === e.target || el.contains(e.target))) return;
      gestos.get(m.pedido)?.();
      gestos.delete(m.pedido);
      disparar('ajuda.feito', { type: 'ajuda', op: 'feito', pedido: m.pedido });
    };
    document.addEventListener(m.tipo, ouvinte, true);
    gestos.set(m.pedido, () => document.removeEventListener(m.tipo, ouvinte, true));
  }

  // O "Fazer por mim" de um passo: o shell não alcança o documento do quadro, e o gesto no
  // controle acontece aqui. O clique vai pelo `click()` do elemento, como o shell faz com os dele.
  function ajudaFazer(m) {
    const el = acharNoQuadro(m.alvo);
    const responder = (ok) => disparar('ajuda.feito', { type: 'ajuda', op: 'feito', pedido: m.pedido, ok });
    if (!el) { responder(false); return; }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (m.verbo === 'digitar') {
      el.focus();
      if ('value' in el) el.value = String(m.texto ?? ''); else el.textContent = String(m.texto ?? '');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const r = retanguloDe(el);
      const pos = { clientX: r.x + r.w / 2, clientY: r.y + r.h / 2, bubbles: true, cancelable: true };
      if (m.botao === 'direito') el.dispatchEvent(new window.MouseEvent('contextmenu', { ...pos, button: 2, buttons: 2 }));
      else if (m.botao === 'duplo') { el.click(); el.dispatchEvent(new window.MouseEvent('dblclick', { ...pos, detail: 2 })); }
      else el.click();
    }
    responder(true);
  }

  // No modo ligado, o clique seguinte não chega ao app: ele vira a pergunta "o que é isto?".
  let modoDaAjuda = null;
  function ajudaModo(m) {
    modoDaAjuda?.();
    modoDaAjuda = null;
    if (!m.ligado || typeof document === 'undefined') return;
    const engolir = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type !== 'click') return;
      modoDaAjuda?.();
      modoDaAjuda = null;
      const t = e.target instanceof Element ? e.target : null;
      const controle = t && (t.closest(COM_NOME) || t);
      const ancora = t && t.closest('[data-ajuda]');
      disparar('ajuda.isto', {
        type: 'ajuda', op: 'isto',
        nome: controle ? nomeNoQuadro(controle) : '',
        ajuda: ancora ? ancora.getAttribute('data-ajuda') : null,
        retangulo: controle ? retanguloDe(controle) : undefined,
      });
    };
    const tipos = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'contextmenu'];
    for (const tipo of tipos) window.addEventListener(tipo, engolir, true);
    modoDaAjuda = () => { for (const tipo of tipos) window.removeEventListener(tipo, engolir, true); };
    disparar('ajuda.ouvindo', { type: 'ajuda', op: 'ouvindo' });
  }

  // O F1 com o foco no quadro nasce no documento do app, e o atalho do shell não o vê. Sem este
  // ouvinte o navegador fica com a tecla e abre a central de ajuda dele numa aba. O SDK a passa ao
  // shell, que abre a Ajuda da janela (o Shift+F1 liga o "O que é isto?"). O ouvinte fica na
  // borbulha, e um app que já tratou o F1 com `preventDefault` fica com a tecla.
  if (typeof window.addEventListener === 'function') noAmbienteFaca(() => {
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'F1' || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      e.preventDefault();
      disparar('ajuda.tecla', { type: 'ajuda', op: 'tecla', isto: e.shiftKey });
    });
  });

  // ── As teclas do ambiente, repassadas sem o app pedir ──────────────────────────────────────
  //
  // O Alt+Tab, o Alt+F4, o F11, o F6 (que leva o teclado da janela à barra de tarefas) e as
  // combinações com Super valem para o ambiente inteiro, e com o foco no quadro nascem no documento
  // do app. O SDK as entrega ao shell, que decide o que cada uma
  // faz. Um app que já tratou a tecla com `preventDefault` fica com ela. Alt+[ e os vizinhos dele
  // ficam com o app enquanto a pessoa escreve num campo, e num Mac, onde a Option com um símbolo
  // escreve um caractere, ficam sempre.
  if (typeof window.addEventListener === 'function') noAmbienteFaca(() => {
    const noMac = /mac/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '');
    const escrevendo = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || ''));
    const doAmbiente = (e) => {
      const { key, altKey: alt, ctrlKey: ctrl, metaKey: meta, shiftKey: shift } = e;
      if (key === 'F6') return !alt && !ctrl && !meta;
      if (key === 'F11') return !alt && !ctrl && !meta && !shift;
      if (alt && !ctrl && !meta) return key === 'Tab' || (!shift && (key === 'F4' || (!noMac && '[]=-'.includes(key) && !escrevendo(e.target))));
      if (ctrl && shift && !alt && !meta) return key === 'Escape';
      if (meta && !noMac && !alt && !ctrl && !shift) return /^(Arrow(Left|Right|Up|Down)|[demins1-9])$/i.test(key);
      return false;
    };
    const mandar = (e, solta) => disparar('janela.tecla', {
      type: 'window', op: 'tecla', key: e.key, code: e.code, alt: e.altKey, ctrl: e.ctrlKey, shift: e.shiftKey, meta: e.metaKey, solta,
    });
    let alternando = false;
    let superSozinho = false;
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Meta') { superSozinho = !e.repeat || superSozinho; return; }
      superSozinho = false;
      if (e.defaultPrevented || !(doAmbiente(e) || (alternando && e.key === 'Escape'))) return;
      e.preventDefault();
      if (e.repeat && e.key !== 'Tab') return;
      if (e.key === 'Tab') alternando = true;
      mandar(e, false);
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Alt' && alternando) { alternando = false; mandar(e, true); }
      if (e.key === 'Meta' && superSozinho && !noMac) { superSozinho = false; mandar(e, false); mandar(e, true); }
    });
  });

  // ── Os erros do app, relatados sem o app pedir ────────────────────────────────────────────
  //
  // A exceção sem tratamento e a promessa rejeitada sem `catch` dentro do quadro vão ao shell por
  // `vssh.app.relatarErro`, e de lá ao log do ambiente. O app não escreve nada para isso, e o
  // shell decide o que manda e quando. Fora do ambiente o console do navegador continua sendo o
  // lugar, e nada se instala.
  if (typeof window.addEventListener === 'function') noAmbienteFaca(() => {
    const relatar = (mensagem, pilha, fonte, linha, coluna, tipo) => {
      try { vssh.app.relatarErro(mensagem, pilha, fonte, linha, coluna, tipo); } catch { /* relatar não lança */ }
    };
    window.addEventListener('error', (ev) => {
      // A falha de carga de um recurso chega como `Event` simples, no elemento.
      if (typeof ErrorEvent === 'function' && !(ev instanceof ErrorEvent)) return;
      relatar(String(ev.message || ''), ev.error && ev.error.stack, ev.filename, ev.lineno, ev.colno, 'erro');
    });
    window.addEventListener('unhandledrejection', (ev) => {
      const r = ev.reason;
      relatar(r instanceof Error ? `${r.name}: ${r.message}` : String(r), r && r.stack, undefined, undefined, undefined, 'rejeicao');
    });
  });

  // ── O título, espelhado sem o app pedir ───────────────────────────────────────────────────
  //
  // O shell lê o título uma vez, no `load` do iframe, e todo web app que abre um documento troca
  // `document.title` depois disso. Observar é o que faz um app portado funcionar sem editar o
  // app: o mesmo código que dá o título à aba dá o título à janela.
  //
  // Numa página de outra origem o shell não lê nem o primeiro título, e o primeiro que não for
  // vazio vai daqui.
  if (typeof MutationObserver === 'function' && typeof document !== 'undefined') noAmbienteFaca(() => {
    let ultimo = deOutraOrigem ? '' : document.title;
    const sincronizar = () => {
      if (document.title === ultimo) return;
      ultimo = document.title;
      vssh.app.titulo(ultimo);
    };
    const observar = () => {
      const el = document.querySelector('title');
      if (el) new MutationObserver(sincronizar).observe(el, { childList: true, characterData: true, subtree: true });
      // `document.title = x` sem `<title>` no HTML cria o elemento; observar o head cobre isso.
      if (document.head) new MutationObserver(sincronizar).observe(document.head, { childList: true });
      sincronizar();
    };
    if (document.head) observar();
    else document.addEventListener('DOMContentLoaded', observar, { once: true });
  });

  // O gancho do Web Audio entra na carga também enquanto o aperto de mão não respondeu: um contexto
  // criado antes dele ficaria fora do mixer. Até o shell mandar um volume, o ganho é 1, e o som
  // da página sai como sairia sem o gancho.
  if (noAmbiente || aguardando) instalarWebAudio();
  noAmbienteFaca(() => {
    if (typeof document === 'undefined') { /* sem DOM não há mídia a adotar */ }
    else if (document.documentElement || !document.addEventListener) iniciarAudio();
    else document.addEventListener('DOMContentLoaded', iniciarAudio, { once: true });

    // As permissões já na carga, sem esperar o push do shell no `load` do iframe: `urlFor` é
    // síncrona e um app pode montar um `<img src>` antes daquele evento.
    vssh.arquivos.permissoes().then(adotar).catch(() => {});
  });
})();

// A File System Access API sobre o shell VSSH: a parte do SDK web que faz um web app "que abre uma
// pasta local" rodar como vssh-app sem fork. Logseq web, Excalidraw, tldraw e a maioria dos
// editores chamam `showDirectoryPicker()` e trabalham a partir do handle devolvido; se o handle
// funciona, o app funciona.
//
// Sobre o shell, e não sobre um filesystem do próprio app: o portal já tem a API de arquivos e o
// desktop já tem o seletor, então o app portado ganha FSA sem backend de filesystem nenhum. Só o
// que o usuário escolheu num seletor fica alcançável, e quem impõe isso é o shell; um app que
// reimplementasse o protocolo não ganharia nada além do que o usuário concedeu.
//
// Entra no `_sdk/vssh.js` depois do runtime, e lê `window.vssh.arquivos`.
(function () {
  'use strict';

  if (!window.vssh) {
    console.warn('[vssh] o polyfill de File System Access precisa do runtime antes.');
    return;
  }
  // Um navegador que já tem a API de verdade, fora do ambiente: nada a sequestrar.
  if (window.showDirectoryPicker && !window.vssh.noAmbiente) return;
  // Uma plataforma aberta como hiperlink carrega o SDK do portal, de outra origem, e fica com a API
  // do navegador, sobre o computador da pessoa: os arquivos da estação chegam a ela pelos verbos
  // de `vssh.arquivos`, e um `File` preguiçoso dependeria de `urlFor`, que não a serve.
  try {
    const s = document.currentScript;
    if (s && s.src && new URL(s.src, location.href).origin !== location.origin) return;
  } catch { /* sem currentScript legível: vale o caminho do vssh-app */ }

  const arquivos = window.vssh.arquivos;
  const basename = (p) => p.replace(/\/+$/, '').split('/').pop() || p;
  const join = (dir, name) => `${dir.replace(/\/+$/, '')}/${name}`;
  // O caminho de um item da pasta. Como no navegador, um nome vazio, `.`, `..` ou com barra é um
  // `TypeError`: `removeEntry('', { recursive: true })` apagaria a própria pasta.
  function filho(dir, name) {
    const nome = String(name);
    if (!nome || nome === '.' || nome === '..' || nome.includes('/')) {
      throw new TypeError(`'${nome}' não é um nome de arquivo ou de pasta`);
    }
    return join(dir, nome);
  }

  // As classes nativas, guardadas antes da troca dos globais. O OPFS continua nativo (ver o fim
  // do arquivo), então `navigator.storage.getDirectory()` devolve handles nativos, e o
  // `instanceof` deles precisa continuar respondendo sim.
  const NATIVO = {
    handle: window.FileSystemHandle,
    arquivo: window.FileSystemFileHandle,
    diretorio: window.FileSystemDirectoryHandle,
  };
  const marcaDe = (x) => (x && typeof x === 'object' ? x.__vsshHandle : null);
  const ehNativo = (x, Classe) =>
    typeof Classe === 'function' && x != null && Object.prototype.isPrototypeOf.call(Classe.prototype, x);


  // ── Handles ───────────────────────────────────────────────────────────────────────────────
  //
  // Apps persistem handles no IndexedDB, e o structured clone não transporta objeto com métodos:
  // o handle chegaria do outro lado vazio, e o app abriria o grafo do usuário como se estivesse
  // em branco. Todo handle carrega uma forma serializável (`__vsshHandle`), e o envelope de
  // IndexedDB no fim do arquivo reidrata na leitura.

  // Um File preguiçoso: só busca o conteúdo quando alguém pede. Apps que abrem uma pasta chamam
  // `getFile()` para todo arquivo dela, recursivamente, e só depois filtram; com busca ansiosa um
  // grafo de 300 arquivos viraria 600 requisições. `size` e `lastModified` vêm da listagem.
  //
  // O limite estrutural, medido num Chrome de verdade: um objeto que finge ser `Blob` só é um
  // `Blob` para quem chama os métodos que ele sobrescreve. `Response`, `FileReader` e o construtor
  // de `Blob` leem a sequência de bytes interna, que `super([])` deixa vazia, e `new Blob([f])`
  // sai com `size` certo e conteúdo vazio. O que cada caminho faz hoje:
  //
  //     await f.text() / f.arrayBuffer() / f.bytes()  métodos sobrescritos
  //     f.slice(a, b)                                 faixa nova, lida por Range HTTP
  //     URL.createObjectURL(f)                        URL do portal (interceptado)
  //     new Response(f) / new Request(…, {body: f})    corpo vira f.stream() (interceptado)
  //     fetch(url, { body: f })                       Blob real, carregado (interceptado)
  //     FileReader.readAs*                            carrega e despacha (interceptado)
  //     new Blob([f]) · FormData.append               0 bytes, com aviso (sem conserto)
  //
  // Os dois últimos são síncronos e leem na hora; não há onde encaixar um `await`. Eles avisam no
  // console, e passam a funcionar sozinhos quando o conteúdo já foi lido antes.
  class LazyFile extends Blob {
    /** `faixa` só vem de `slice()`: `{ inicio, tipo }`, com `meta.size` sendo o tamanho da faixa. */
    constructor(path, name, meta, faixa) {
      super([]);
      this._path = path;
      this._name = name;
      this._size = Number(meta && meta.size) || 0;
      this._mtime = meta && meta.mtime ? Number(meta.mtime) : Date.now();
      this._bytes = null;
      this._inicio = faixa ? Number(faixa.inicio) || 0 : 0;
      this._ehFaixa = !!faixa;
      this._tipo = (faixa && faixa.tipo) || '';
    }
    get name() { return this._name; }
    get size() { return this._size; }
    get lastModified() { return this._mtime; }
    get type() { return this._tipo; }

    async _load() {
      if (!this._bytes) {
        this._bytes = this._ehFaixa
          ? await lerFaixa(this._path, this._inicio, this._size)
          : await arquivos.lerBytes(this._path);
      }
      return this._bytes;
    }
    async arrayBuffer() {
      const b = await this._load();
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    }
    async text() { return new TextDecoder().decode(await this._load()); }
    async bytes() { return this._load(); }
    stream() {
      const self = this;
      return new ReadableStream({
        async pull(controller) {
          controller.enqueue(await self._load());
          controller.close();
        },
      });
    }

    // Fatiar é a operação primária de todo leitor de Parquet, HDF5, Zarr e DICOM: eles leem por
    // faixa em vez de carregar o arquivo. Com o conteúdo já em mãos, um `Blob` real é melhor que
    // um preguiçoso, porque funciona em todos os caminhos da plataforma.
    slice(inicio, fim, tipo) {
      const [a, b] = faixaNormalizada(inicio, fim, this._size);
      if (this._bytes) return new Blob([this._bytes.subarray(a, b)], { type: tipo });
      return new LazyFile(this._path, this._name, { size: b - a, mtime: this._mtime },
        { inicio: this._inicio + a, tipo });
    }
  }

  // Como a especificação do Blob manda: índice negativo conta do fim, e faixa invertida é vazia.
  function faixaNormalizada(inicio, fim, tamanho) {
    const corta = (v, padrao) => {
      if (v === undefined || v === null) return padrao;
      v = Math.trunc(Number(v)) || 0;
      return v < 0 ? Math.max(tamanho + v, 0) : Math.min(v, tamanho);
    };
    const a = corta(inicio, 0);
    const b = corta(fim, tamanho);
    return [a, Math.max(a, b)];
  }

  /**
   * Lê uma faixa de bytes, por um `Range` HTTP sobre a URL que o shell já serve: é o que torna
   * útil abrir um arquivo de 2 GB para ler 64 KB dele. Só o `206` autoriza usar o corpo como a
   * faixa; um `200` é o servidor ignorando o `Range`, e aí fatiamos aqui, desde que o corpo seja
   * grande o bastante para conter a faixa (um corpo curto é uma página de erro, e fatiá-la
   * devolveria lixo com cara de conteúdo). Sem rede, o caminho de baixo lê tudo pela ponte.
   */
  async function lerFaixa(caminho, inicio, tamanho) {
    const url = typeof arquivos.urlFor === 'function' ? arquivos.urlFor(caminho) : null;
    if (url && typeof fetch === 'function') {
      try {
        const r = await fetch(url, { headers: { Range: `bytes=${inicio}-${inicio + tamanho - 1}` } });
        if (r.ok) {
          const buf = new Uint8Array(await r.arrayBuffer());
          if (r.status === 206 && buf.length === tamanho) return buf;
          if (r.status === 200 && buf.length >= inicio + tamanho) return buf.subarray(inicio, inicio + tamanho);
        }
      } catch { /* rede fora: o caminho de baixo responde */ }
    }
    const tudo = await arquivos.lerBytes(caminho);
    return tudo.subarray(inicio, inicio + tamanho);
  }

  /**
   * A base dos dois handles. O Chrome já tem `FileSystemHandle`, e com a nativa `h instanceof
   * FileSystemHandle` responderia não para todo handle nosso. A base é a nossa, e o
   * `instanceof` aceita as duas procedências: os nossos handles e os nativos do OPFS.
   */
  class VsshHandle {
    static [Symbol.hasInstance](x) { return !!marcaDe(x) || ehNativo(x, NATIVO.handle); }

    get _path() { return this.__vsshHandle.path; }

    async queryPermission(d = {}) { return queryPermission(this, d); }
    async requestPermission(d = {}) { return requestPermission(this, d); }
    async isSameEntry(other) { return !!(other && other.__vsshHandle) && other.__vsshHandle.path === this._path; }

    /**
     * `move(novoNome)`, `move(pastaDestino)` e `move(pastaDestino, novoNome)`, as três formas
     * da especificação. O handle se atualiza no lugar: um que continuasse apontando para o
     * caminho velho seria um handle morto que parece vivo.
     */
    async move(destino, novoNome) {
      const pasta = destino && destino.__vsshHandle && destino.__vsshHandle.kind === 'directory' ? destino : null;
      const nome = pasta ? String(novoNome ?? this.name) : String(destino ?? this.name);
      const paiAtual = this._path.slice(0, this._path.lastIndexOf('/')) || '';
      const novo = filho(pasta ? pasta._path : paiAtual, nome);
      await arquivos.renomear(this._path, novo);
      this.__vsshHandle.path = novo;
      this.name = nome;
    }

    /** Apaga o que este handle aponta. Diretório com conteúdo exige `{ recursive: true }`. */
    async remove(opts = {}) {
      await apagar(this._path, !!opts.recursive);
    }
  }

  /**
   * O `apagar` do shell é incondicional, e a especificação da FSA não é: apagar um diretório com
   * conteúdo sem `{ recursive: true }` lança `InvalidModificationError`. A conferência é um
   * `listar`: arquivo não lista, e diretório vazio lista vazio. Uma listagem que falhou só deixa
   * apagar quando o stat diz, com todas as letras, que ali não há um diretório.
   */
  async function apagar(caminho, recursive) {
    if (!recursive) {
      const { items = [] } = await arquivos.listar(caminho).catch(async (err) => {
        const meta = await consultarOuFalhar(caminho);
        if (meta.isDirectory !== false) throw err;
        return { items: [] };
      });
      if (items.length) {
        const err = new Error(`'${basename(caminho)}' não está vazio: passe { recursive: true } para apagar o conteúdo.`);
        err.name = 'InvalidModificationError';
        throw err;
      }
    }
    await arquivos.apagar(caminho);
  }

  class VsshFileHandle extends VsshHandle {
    static [Symbol.hasInstance](x) {
      return (marcaDe(x) || {}).kind === 'file' || ehNativo(x, NATIVO.arquivo);
    }
    constructor(path, meta) {
      super();
      this.kind = 'file';
      this.name = basename(path);
      this._meta = meta || null;
      this.__vsshHandle = { v: 1, kind: 'file', path };
    }

    // A listagem que criou o handle já trouxe tamanho e data, e a primeira leitura os usa. Da
    // segunda em diante o arquivo pode ter mudado, e o tamanho antigo cortaria a leitura no meio.
    async getFile() {
      const meta = this._meta || await consultarOuFalhar(this._path);
      this._meta = null;
      return new LazyFile(this._path, this.name, meta);
    }

    // Um `WritableStream` de verdade, porque apps fazem `contents.pipeTo(writable)`, e isso exige
    // a classe real. `write`, `seek` e `truncate` entram como propriedades próprias, que é o que
    // a especificação de `FileSystemWritableFileStream` faz por cima de `WritableStream`. O
    // conteúdo se junta na página, e o arquivo só muda no `close()`.
    async createWritable(opts = {}) {
      const path = this._path;
      const handle = this;
      const escrita = new EscritaEmMemoria(opts.keepExistingData ? await conteudoOuNada(path) : null);
      const stream = new WritableStream({
        write: (pedaco) => escrita.receber(pedaco),
        async close() {
          handle._meta = null;
          // Texto puro segue pela rota de texto; qualquer byte real vai pela rota binária, porque
          // texto-codificar um PNG o corrompe sem aviso.
          const texto = escrita.texto();
          if (texto !== null) return arquivos.escrever(path, texto);
          return arquivos.escreverBytes(path, await escrita.bytes());
        },
      });
      // O writer é solto na hora: com ele preso, o `abort()` e o `close()` do app lançariam.
      const mandar = (pedaco) => {
        const writer = stream.getWriter();
        try { return writer.write(pedaco); } finally { writer.releaseLock(); }
      };
      stream.write = async (dado) => mandar(dado);
      stream.seek = async (position) => mandar({ type: 'seek', position });
      stream.truncate = async (size) => mandar({ type: 'truncate', size });
      return stream;
    }
  }

  /**
   * O que um `createWritable()` recebeu até o `close()`, com o cursor da especificação: `write` na
   * posição, `seek` e `truncate`. A escrita em sequência, que é quase toda, guarda os pedaços como
   * vieram; a primeira que sai da sequência os junta num buffer só.
   */
  class EscritaEmMemoria {
    /** `inicial` são os bytes de `keepExistingData`, com o cursor no começo deles. */
    constructor(inicial) {
      this._pedacos = [];
      this._buf = inicial;
      this._tamanho = inicial ? inicial.length : 0;
      this._cursor = 0;
    }

    async receber(dado) {
      if (ehComando(dado)) {
        const { type, position, size, data } = dado;
        if (type === 'seek') { await this._irPara(position); return; }
        if (type === 'truncate') { await this._cortar(size); return; }
        if (position !== undefined && position !== null) await this._irPara(position);
        dado = data;
      }
      // Um `File` nosso tem os bytes no servidor, e é aqui, onde cabe um `await`, que eles vêm.
      if (dado instanceof Blob) dado = new Uint8Array(await dado.arrayBuffer());
      else if (dado instanceof ArrayBuffer) dado = new Uint8Array(dado.slice(0));
      else if (ArrayBuffer.isView(dado)) dado = new Uint8Array(dado.buffer, dado.byteOffset, dado.byteLength).slice();
      else dado = String(dado);
      if (!this._buf) { this._pedacos.push(dado); return; }
      const bytes = typeof dado === 'string' ? new TextEncoder().encode(dado) : dado;
      this._caber(this._cursor + bytes.length);
      this._buf.set(bytes, this._cursor);
      this._cursor += bytes.length;
      this._tamanho = Math.max(this._tamanho, this._cursor);
    }

    /** O texto inteiro, quando só chegou texto e em sequência; senão, `null`. */
    texto() {
      return !this._buf && this._pedacos.every((p) => typeof p === 'string') ? this._pedacos.join('') : null;
    }

    async bytes() {
      if (!this._buf) await this._juntar();
      return this._buf.subarray(0, this._tamanho);
    }

    async _juntar() {
      if (this._buf) return;
      this._buf = new Uint8Array(await new Blob(this._pedacos).arrayBuffer());
      this._pedacos = [];
      this._tamanho = this._cursor = this._buf.length;
    }

    async _irPara(posicao) {
      await this._juntar();
      this._cursor = inteiro(posicao);
    }

    async _cortar(tamanho) {
      await this._juntar();
      tamanho = inteiro(tamanho);
      this._caber(tamanho);
      this._buf.fill(0, Math.min(tamanho, this._tamanho));
      this._tamanho = tamanho;
      this._cursor = Math.min(this._cursor, tamanho);
    }

    // Dobra em vez de crescer no tamanho exato: um app que grava em blocos pequenos copiaria tudo a cada um.
    _caber(tamanho) {
      if (tamanho <= this._buf.length) return;
      const maior = new Uint8Array(Math.max(tamanho, this._buf.length * 2));
      maior.set(this._buf.subarray(0, this._tamanho));
      this._buf = maior;
    }
  }

  /** Um `{ type: 'write' | 'seek' | 'truncate', … }`, ou o `{ data }` que alguns apps mandam sem o tipo. */
  function ehComando(x) {
    return !!x && typeof x === 'object' && !ArrayBuffer.isView(x) && !(x instanceof Blob)
      && !(x instanceof ArrayBuffer) && ('type' in x || 'data' in x);
  }

  function inteiro(v) {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) throw new TypeError(`[vssh] posição ou tamanho inválido: ${v}`);
    return n;
  }

  // "Não consegui perguntar" e "não existe" pedem ações opostas. Só o 404 do servidor vira
  // `NotFoundError` ou autoriza criar; uma queda da rede sobe como erro. Trocadas, um
  // `getFileHandle(nome, { create: true })` no meio de uma piscada zeraria o arquivo da pessoa.

  async function existe(caminho) { return (await arquivos.existe(caminho)).exists; }

  /** O stat de um caminho: `NotFoundError` quando ele não existe, e o erro original no resto. */
  async function consultarOuFalhar(caminho) {
    try { return await arquivos.consultar(caminho); } catch (err) {
      if (await existe(caminho)) throw err;
      throw notFound(basename(caminho));
    }
  }

  /** Os bytes do arquivo, ou `null` quando ele não existe. */
  async function conteudoOuNada(caminho) {
    try { return await arquivos.lerBytes(caminho); } catch (err) {
      if (await existe(caminho)) throw err;
      return null;
    }
  }

  class VsshDirectoryHandle extends VsshHandle {
    static [Symbol.hasInstance](x) {
      return (marcaDe(x) || {}).kind === 'directory' || ehNativo(x, NATIVO.diretorio);
    }
    constructor(path) {
      super();
      this.kind = 'directory';
      this.name = basename(path);
      this.__vsshHandle = { v: 1, kind: 'directory', path };
    }

    async *entries() {
      const { items = [] } = await arquivos.listar(this._path);
      for (const it of items) {
        const p = join(this._path, it.name);
        // `size` e `mtime` seguem junto, para `getFile()` não custar um stat por arquivo.
        yield [it.name, it.type === 'directory' || it.isDirectory
          ? new VsshDirectoryHandle(p)
          : new VsshFileHandle(p, { size: it.size, mtime: it.mtime })];
      }
    }
    async *keys() { for await (const [n] of this.entries()) yield n; }
    async *values() { for await (const [, h] of this.entries()) yield h; }
    [Symbol.asyncIterator]() { return this.entries(); }

    async getFileHandle(name, opts = {}) {
      const p = filho(this._path, name);
      if (!await existe(p)) {
        if (!opts.create) throw notFound(name);
        // Outra janela pode ter criado e escrito o arquivo depois da pergunta: `seNovo` nunca o
        // esvazia, e o arquivo dela é o que o app recebe.
        await arquivos.escrever(p, '', true).catch(async (err) => { if (!await existe(p)) throw err; });
      }
      return new VsshFileHandle(p);
    }

    async getDirectoryHandle(name, opts = {}) {
      const p = filho(this._path, name);
      if (!await existe(p)) {
        if (!opts.create) throw notFound(name);
        await arquivos.criarPasta(p);
      }
      return new VsshDirectoryHandle(p);
    }

    async removeEntry(name, opts = {}) {
      await apagar(filho(this._path, name), !!opts.recursive);
    }

    async resolve(possible) {
      const p = possible && possible.__vsshHandle && possible.__vsshHandle.path;
      if (!p || !p.startsWith(`${this._path}/`)) return null;
      return p.slice(this._path.length + 1).split('/');
    }
  }

  // Os apps distinguem `NotFoundError` de erro genérico para decidir entre criar e falhar, e
  // tratam `AbortError` como "o usuário desistiu"; sem os nomes certos eles mostram um erro que
  // não aconteceu.
  function notFound(name) {
    const err = new Error(`não encontrado: ${name}`);
    err.name = 'NotFoundError';
    return err;
  }
  function abortError() {
    const err = new Error('o usuário cancelou a seleção');
    err.name = 'AbortError';
    return err;
  }

  // ── Permissão: perguntar a quem decide ────────────────────────────────────────────────────
  //
  // Um handle restaurado do IndexedDB pode já não ter permissão nenhuma; responder `granted` sem
  // perguntar deixaria o app ser negado na primeira operação, com um stack trace no lugar de uma
  // explicação. `ask()` tem três respostas: `true`, `false` e `null` (não obtive resposta: um
  // shell sem o verbo, um erro, o prazo). "Não" e "não sei" pedem ações opostas, e tratar `null`
  // como `false` mandaria o app reconceder uma permissão que ele já tem. Sem a quem perguntar, os
  // dois respondem `granted`, que é o único comportamento que não incomoda o usuário à toa.
  async function ask(handle) {
    if (typeof arquivos.permissoes !== 'function') return null;
    const v = await arquivos.permissoes(handle._path).catch(() => null);
    return typeof v === 'boolean' ? v : null;
  }

  // `mode` (`'read'` | `'readwrite'`) é aceito e ignorado: todo grant do shell é readwrite, e
  // readwrite satisfaz read. O parâmetro existe para o dia em que o shell tiver grants por modo.
  async function queryPermission(handle) {
    const v = await ask(handle);
    if (v === null) return 'granted';
    return v ? 'granted' : 'prompt';
  }

  async function requestPermission(handle) {
    const v = await ask(handle);
    if (v === null) return 'granted';
    if (v) return 'granted';

    // Abrir seletor exige gesto do usuário, e a regra é do navegador. Sem isto, um
    // `requestPermission` no meio do boot (o Logseq faz, ao restaurar o grafo) abriria um seletor
    // que ninguém pediu.
    if (typeof navigator !== 'undefined' && navigator.userActivation && !navigator.userActivation.isActive) {
      return 'prompt';
    }

    const titulo = `Escolha novamente: ${handle.name}`;
    if (handle.kind === 'directory') await arquivos.escolherPasta(titulo);
    else await arquivos.escolherArquivo(titulo);

    // Escolher outro caminho não concede este: o handle continua apontando para onde apontava.
    const depois = await ask(handle);
    if (depois === null) return 'granted';
    return depois ? 'granted' : 'denied';
  }

  // Reidrata um valor lido do IndexedDB. Desce em objeto simples e array porque o handle nem
  // sempre é o valor guardado: apps guardam `{ handle, lastOpened }` e afins. A profundidade tem
  // teto, que é custo e proteção contra ciclo ao mesmo tempo; Map, Set, typed array e Blob ficam
  // de fora, porque não é onde apps guardam handle.
  const REHYDRATE_MAX_DEPTH = 4;

  function rehydrate(v, depth = 0) {
    if (!v || typeof v !== 'object') return v;
    const h = v.__vsshHandle;
    if (h && h.path) return h.kind === 'directory' ? new VsshDirectoryHandle(h.path) : new VsshFileHandle(h.path);
    if (depth >= REHYDRATE_MAX_DEPTH) return v;
    if (Array.isArray(v)) return v.map((it) => rehydrate(it, depth + 1));
    // A marca de tipo, e não `Object.prototype`, que é sensível a realm: um objeto vindo de outro
    // documento tem outro protótipo. O que este teste exclui é objeto de plataforma.
    if (Object.prototype.toString.call(v) !== '[object Object]') return v;
    let changed = false;
    const out = {};
    for (const k of Object.keys(v)) {
      out[k] = rehydrate(v[k], depth + 1);
      if (out[k] !== v[k]) changed = true;
    }
    return changed ? out : v;
  }

  // ── A API pública ─────────────────────────────────────────────────────────────────────────
  //
  // Os descritores dos seletores com tradução são traduzidos; os que não têm avisam, em vez de
  // serem ignorados em silêncio.

  /**
   * `types` da FSA para a string de filtro do seletor do desktop, no formato do Qt/KDE: grupos
   * separados por `;;`, cada um `Nome (padrões)`.
   *
   *     [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } }]
   *       vira "Markdown (*.md *.markdown)"
   */
  function filtroDeTypes(types) {
    if (!Array.isArray(types) || !types.length) return undefined;
    const grupos = [];
    for (const t of types) {
      const exts = [];
      for (const lista of Object.values((t && t.accept) || {})) {
        for (const e of (Array.isArray(lista) ? lista : [lista])) {
          const s = String(e || '').trim();
          if (s) exts.push(s.startsWith('.') ? `*${s}` : `*.${s}`);
        }
      }
      if (!exts.length) continue;
      const padroes = exts.join(' ');
      grupos.push(t.description ? `${t.description} (${padroes})` : padroes);
    }
    return grupos.length ? grupos.join(';;') : undefined;
  }

  /**
   * `startIn` aceita um handle ou um nome bem-conhecido (`'documents'`, `'downloads'`). O handle
   * é só o caminho dele; o nome dependeria de o shell saber os diretórios XDG do usuário, e ele
   * não sabe.
   */
  function dirDeStartIn(startIn) {
    if (!startIn) return undefined;
    const h = startIn.__vsshHandle;
    if (h && h.path) return h.kind === 'directory' ? h.path : h.path.slice(0, h.path.lastIndexOf('/')) || '/';
    if (typeof startIn === 'string') {
      console.warn(`[vssh] startIn: '${startIn}' é um diretório bem-conhecido, e o shell não os resolve; `
        + 'o seletor abre no lugar de sempre. Passe um handle para escolher onde abrir.');
    }
    return undefined;
  }

  window.showDirectoryPicker = async function (opts = {}) {
    const path = await arquivos.escolherPasta(opts.title, dirDeStartIn(opts.startIn));
    if (!path) throw abortError();
    return new VsshDirectoryHandle(path);
  };

  window.showOpenFilePicker = async function (opts = {}) {
    if (opts.multiple) {
      // Um array de um só, calado, seria o app recebendo a forma certa com o conteúdo errado.
      console.warn('[vssh] showOpenFilePicker({multiple:true}): o seletor do desktop é de escolha única, '
        + 'e você vai receber um array de um item. Chame de novo para cada arquivo, ou peça uma pasta '
        + 'com showDirectoryPicker().');
    }
    const path = await arquivos.escolherArquivo(opts.title, filtroDeTypes(opts.types), dirDeStartIn(opts.startIn));
    if (!path) throw abortError();
    return [new VsshFileHandle(path)];
  };

  window.showSaveFilePicker = async function (opts = {}) {
    const path = await arquivos.escolherDestino(opts.title, filtroDeTypes(opts.types),
      dirDeStartIn(opts.startIn), opts.suggestedName);
    if (!path) throw abortError();
    return new VsshFileHandle(path);
  };

  /**
   * Os handles do que já foi concedido, sem seletor. Um app pode ter a permissão e não ter o
   * handle: os caminhos concedidos moram no servidor e atravessam o computador, o IndexedDB do
   * app não. Escolher é consentir, e a pessoa escolheu; o que falta aqui é um objeto. O `kind`
   * sai de um stat, porque adivinhar pelo formato do caminho erraria em `/home/ana/dados.2024`;
   * o que não existe mais some da lista em vez de virar um handle morto.
   */
  arquivos.handlesConcedidos = async function () {
    const caminhos = typeof arquivos.concedidos === 'function' ? arquivos.concedidos() : [];
    const out = [];
    for (const p of caminhos) {
      let meta;
      try { meta = await arquivos.consultar(p); } catch { continue; }
      if (!meta) continue;
      const ehDir = meta.type === 'directory' || meta.isDirectory === true || meta.kind === 'directory';
      out.push(ehDir ? new VsshDirectoryHandle(p) : new VsshFileHandle(p, meta));
    }
    return out;
  };

  window.FileSystemHandle = VsshHandle;
  window.FileSystemFileHandle = VsshFileHandle;
  window.FileSystemDirectoryHandle = VsshDirectoryHandle;

  // ── URL.createObjectURL sobre um File preguiçoso ──────────────────────────────────────────
  //
  // `img.src = URL.createObjectURL(await handle.getFile())` é como quase todo app transforma um
  // handle em imagem, e com um `Blob` preguiçoso o `blob:` sai vazio. A URL HTTP do portal serve
  // os mesmos bytes, com `Range`, autorizada pelo cookie de sessão, que é a única forma que um
  // `<img>` tem de se autenticar.
  if (typeof URL.createObjectURL === 'function') {
    const origCreateObjectURL = URL.createObjectURL.bind(URL);
    const origRevokeObjectURL = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = function (obj) {
      if (obj instanceof LazyFile) return arquivos.urlFor(obj._path);
      return origCreateObjectURL(obj);
    };
    URL.revokeObjectURL = function (url) {
      if (typeof url === 'string' && !url.startsWith('blob:')) return undefined;
      return origRevokeObjectURL(url);
    };
  }

  // ── Os caminhos que leem o File por dentro ────────────────────────────────────────────────
  //
  // Onde cabe um `await`, dá para consertar: `Response`, `Request` e `fetch` aceitam corpo
  // assíncrono, e o `FileReader` é assíncrono por natureza. `new Blob([f])` e `FormData.append`
  // leem na hora, e só podem ficar barulhentos. Todo envelope é passa-adiante para o que não for
  // nosso.
  function avisar(onde) {
    console.warn(`[vssh] ${onde} lê os bytes de forma síncrona e este File ainda não foi carregado; `
      + 'o resultado sai vazio. Faça `await file.arrayBuffer()` (ou `.text()`) antes, ou use '
      + '`new Blob([await file.arrayBuffer()])`.');
  }

  // Trocar o corpo por `f.stream()` mantém a preguiça. `duplex: 'half'` é exigência do Chrome
  // para corpo em stream num `Request`.
  function enveloparCorpo(Classe, ehRequest) {
    if (typeof Classe !== 'function') return Classe;
    return new Proxy(Classe, {
      construct(alvo, args, novoAlvo) {
        const corpo = ehRequest ? args[1] && args[1].body : args[0];
        if (corpo instanceof LazyFile) {
          if (ehRequest) args[1] = Object.assign({}, args[1], { body: corpo.stream(), duplex: 'half' });
          else args[0] = corpo.stream();
        }
        return Reflect.construct(alvo, args, novoAlvo);
      },
    });
  }
  if (typeof Response === 'function') window.Response = enveloparCorpo(Response, false);
  if (typeof Request === 'function') window.Request = enveloparCorpo(Request, true);

  // O `fetch` interno do navegador não usa o `window.Request` envelopado, então sem isto um
  // `fetch(url, { body: f })` subiria vazio mesmo com o `Request` acima.
  if (typeof fetch === 'function') {
    const origFetch = fetch.bind(window);
    window.fetch = async function (entrada, init) {
      if (init && init.body instanceof LazyFile) {
        const f = init.body;
        init = Object.assign({}, init, { body: new Blob([await f.bytes()], { type: f.type }) });
      }
      return origFetch(entrada, init);
    };
  }

  // O `FileReader` carrega e despacha os mesmos eventos que o nativo, na mesma ordem.
  if (typeof FileReader === 'function') {
    const LEITURAS = {
      readAsText: (b, ab, enc) => new TextDecoder(enc || 'utf-8').decode(ab),
      readAsArrayBuffer: (b, ab) => ab,
      readAsBinaryString: (b, ab) => Array.from(new Uint8Array(ab), (c) => String.fromCharCode(c)).join(''),
      readAsDataURL: (b, ab) => {
        let s = '';
        for (const c of new Uint8Array(ab)) s += String.fromCharCode(c);
        return `data:${b.type || 'application/octet-stream'};base64,${btoa(s)}`;
      },
    };
    for (const [metodo, converter] of Object.entries(LEITURAS)) {
      const orig = FileReader.prototype[metodo];
      if (typeof orig !== 'function') continue;
      FileReader.prototype[metodo] = function (blob, extra) {
        if (!(blob instanceof LazyFile)) return orig.call(this, blob, extra);
        const leitor = this;
        // `readyState` e `result` são getters do protótipo nativo; definir na instância é o que
        // deixa o app ler `fr.result` de dentro do `onload`.
        const definir = (chave, valor) => Object.defineProperty(leitor, chave, { value: valor, configurable: true });
        definir('readyState', 1);
        leitor.dispatchEvent(new ProgressEvent('loadstart'));
        blob.arrayBuffer().then(
          (ab) => {
            definir('result', converter(blob, ab, extra));
            definir('readyState', 2);
            leitor.dispatchEvent(new ProgressEvent('load'));
            leitor.dispatchEvent(new ProgressEvent('loadend'));
          },
          (e) => {
            definir('error', e);
            definir('readyState', 2);
            leitor.dispatchEvent(new ProgressEvent('error'));
            leitor.dispatchEvent(new ProgressEvent('loadend'));
          });
      };
    }
  }

  // Os dois sem conserto: quando o conteúdo já foi lido, um `Blob` real toma o lugar do
  // preguiçoso e tudo funciona; quando não foi, resta dizer em voz alta.
  const BlobOriginal = Blob;
  window.Blob = new Proxy(BlobOriginal, {
    construct(alvo, args, novoAlvo) {
      const partes = args[0];
      if (Array.isArray(partes) && partes.some((p) => p instanceof LazyFile)) {
        args = args.slice();
        args[0] = partes.map((p) => {
          if (!(p instanceof LazyFile)) return p;
          if (p._bytes) return p._bytes;
          avisar('new Blob([file])');
          return p;
        });
      }
      return Reflect.construct(alvo, args, novoAlvo);
    },
  });

  if (typeof FormData === 'function') {
    for (const metodo of ['append', 'set']) {
      const orig = FormData.prototype[metodo];
      if (typeof orig !== 'function') continue;
      FormData.prototype[metodo] = function (nome, valor, nomeDoArquivo) {
        if (valor instanceof LazyFile) {
          if (valor._bytes) {
            valor = new File([valor._bytes], nomeDoArquivo || valor.name, { type: valor.type, lastModified: valor.lastModified });
          } else {
            avisar(`FormData.${metodo}()`);
          }
        }
        return nomeDoArquivo === undefined ? orig.call(this, nome, valor) : orig.call(this, nome, valor, nomeDoArquivo);
      };
    }
  }

  // ── OPFS: privado por origem, e não por app ───────────────────────────────────────────────
  //
  // `navigator.storage.getDirectory()` é nativo e funciona: é o que DuckDB-WASM, sqlite-wasm e
  // Pyodide usam para cache local. O problema é que todos os vssh-apps do portal são servidos
  // pela mesma origem, e o "private" do nome é de outros sites, e não de outros apps: o banco de
  // um app e o cache de pacotes de outro dividiriam a mesma raiz. Cada app ganha um subdiretório
  // com o id dele, e o handle devolvido continua nativo. Fora do proxy (uma página solta, um
  // teste) não há outro app com quem colidir, e a raiz fica como está.
  //
  // O que sai junto: OPFS é cache, e nunca a verdade. O padrão do `sqlite-wasm` de usá-lo como
  // armazenamento primário perde tudo ao trocar de máquina, sem erro nenhum.
  function idDoApp() {
    const seg = location.pathname.split('/').filter(Boolean);
    const i = seg.indexOf('app');
    return (i > 0 && seg[i - 1] === 'proxy' && seg[i + 1]) ? seg[i + 1] : null;
  }

  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.getDirectory) {
    const appId = idDoApp();
    if (appId) {
      const raizReal = navigator.storage.getDirectory.bind(navigator.storage);
      navigator.storage.getDirectory = async function () {
        const raiz = await raizReal();
        return raiz.getDirectoryHandle(`vssh-app-${appId}`, { create: true });
      };
    }
  }

  // ── Persistência em IndexedDB ─────────────────────────────────────────────────────────────
  //
  // `__vsshHandle` é dado simples e sobrevive ao clone; aqui só se reconstrói a classe na
  // leitura, para o app receber de volta algo que responde às mesmas chamadas. `get` e `getAll`
  // sobre `IDBObjectStore` e `IDBIndex`: um app que guardasse handle num índice leria de volta um
  // objeto morto. `getAllKeys` fica de fora: chave é chave.
  if (typeof IDBRequest === 'function') {
    const rawResult = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'result').get;

    function hookRequest(proto, method) {
      const orig = proto && proto[method];
      if (typeof orig !== 'function') return;
      proto[method] = function (...args) {
        const req = orig.apply(this, args);
        let cached;
        Object.defineProperty(req, 'result', {
          configurable: true,
          get() {
            if (cached === undefined) cached = rehydrate(rawResult.call(this));
            return cached;
          },
        });
        return req;
      };
    }

    // Num cursor o `result` da requisição é o cursor, e o `value` dele muda a cada `continue()`:
    // o getter vai na instância do cursor e não pode cachear.
    const cursorValue = typeof IDBCursorWithValue !== 'undefined'
      ? (Object.getOwnPropertyDescriptor(IDBCursorWithValue.prototype, 'value') || {}).get
      : null;

    function hookCursor(proto, method) {
      const orig = proto && proto[method];
      if (typeof orig !== 'function' || !cursorValue) return;
      proto[method] = function (...args) {
        const req = orig.apply(this, args);
        Object.defineProperty(req, 'result', {
          configurable: true,
          get() {
            const cursor = rawResult.call(this);
            if (!cursor || cursor.__vsshValueHooked) return cursor;
            cursor.__vsshValueHooked = true;
            Object.defineProperty(cursor, 'value', {
              configurable: true,
              get() { return rehydrate(cursorValue.call(this)); },
            });
            return cursor;
          },
        });
        return req;
      };
    }

    for (const proto of [
      typeof IDBObjectStore !== 'undefined' ? IDBObjectStore.prototype : null,
      typeof IDBIndex !== 'undefined' ? IDBIndex.prototype : null,
    ]) {
      if (!proto) continue;
      hookRequest(proto, 'get');
      hookRequest(proto, 'getAll');
      hookCursor(proto, 'openCursor');
    }
  }
})();
