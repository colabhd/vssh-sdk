'use strict';

// Tuff: o comportamento do núcleo. A gaveta de navegação, o nome e o ícone de arquivo, as abas, a
// trilha, a barra de menus, a tabela, a moldura de app, a lista longa, a árvore e o diálogo.
//
//     TuffGaveta.ligar(raiz)              devolve { abrir, fechar, destruir }
//     TuffNome.desenhar(el, nome, op)     escreve o nome quebrando nos separadores
//     TuffNome.medirAgora(raiz)           refaz o corte dos nomes de uma caixa que mudou de largura
//     TuffNome.cortou(el)                 se o corte escondeu parte do nome
//     TuffArquivo.svg(tipo, opcoes)       desenha o ícone de um arquivo, de um tipo que um app cria,
//                                         de uma pasta ou da lixeira
//     TuffAbas.ligar(tira, opcoes)        a tira de abas: o clique, o teclado e a aba ativa
//     TuffGuias.ligar(tira, aoEscolher)   as guias de uma ficha: o clique, as setas e a guia atual
//     TuffTrilha.desenhar(nav, partes, op) o caminho, recolhendo o meio quando não cabe
//     TuffMenus.ligar(barra, opcoes)      a barra de menus: os rótulos abrem o menu do ambiente
//     TuffTabela.marcar(cab, chave, cresc) a coluna ordenada da tabela, em `aria-sort`
//     TuffTabela.ligar(cab, aoOrdenar)    o clique num cabeçalho ordenável
//     TuffTabela.colunas(raiz, cab, op)   as larguras das colunas, e a alça que arrasta cada uma
//     TuffApp.ligar(raiz, opcoes)         a moldura: a gaveta, o painel, o "Mais" e a forma
//     TuffLista.ligar(recipiente, op)     a lista longa, com só as linhas à vista no DOM
//     TuffArvore.ligar(recipiente, op)    pastas e itens sobre a lista longa, com o teclado
//     TuffDialogo.abrir(opcoes)           uma pergunta dentro do documento; resolve o id do botão
//     TuffDialogo.montar(opcoes)          só a marcação do diálogo, para quem tem a própria moldura
//     TuffDica.titulos()                  o tooltip do Tuff no lugar de todo `title` do documento
//
// E três comportamentos sem chamada: o `.tuff-busca-limpar` esvazia a busca ao lado dele, o
// `.tuff-codigo-copiar` copia o texto do bloco de código onde mora, e o `data-tuff-dica` mostra o
// tooltip.
//
// O shell carrega este arquivo junto de `tuff.css`, e um app o recebe como `_sdk/tuff/tuff.js`.
//
// A maior parte da biblioteca é CSS puro de propósito: switch e controle segmentado são `<input>`
// de verdade, o disclosure é `<details>`, e o que se ganha com isso (teclado, foco, estado
// anunciado a leitor de tela) vem pronto e não se quebra.
//
// A gaveta não cabe nisso. Ela precisa devolver o foco para quem a abriu, fechar no Esc e saber em
// que seção a pessoa está. As três são comportamento, e um `:has(input:checked)` faria a peça
// parecer pronta deixando as três de fora. O nome de arquivo também não cabe: o CSS só corta no
// fim, e o fim de um nome é a extensão.

(function () {

  const ABERTA = 'tuff-gaveta--aberta';
  const ATIVO = 'tuff-gaveta-item--ativo';

  /**
   * Liga uma `.tuff-gaveta`.
   *
   * A marcação esperada, e tudo é opcional menos a raiz:
   *
   *     <div class="tuff-gaveta">
   *       <div class="tuff-gaveta-veu"></div>
   *       <nav class="tuff-gaveta-lateral">
   *         <button class="tuff-gaveta-item" data-alvo="id-da-secao"><span>Rótulo</span></button>
   *       </nav>
   *       <div class="tuff-gaveta-corpo"> … <section id="id-da-secao"> … </div>
   *     </div>
   *
   * O botão que abre vive fora da lateral, com `data-tuff-gaveta-abrir`.
   */
  function ligar(raiz, opcoes) {
    if (!raiz) return { abrir() {}, fechar() {}, destruir() {} };
    const o = opcoes || {};
    const lateral = raiz.querySelector('.tuff-gaveta-lateral');
    const corpo = raiz.querySelector('.tuff-gaveta-corpo');
    const veu = raiz.querySelector('.tuff-gaveta-veu');
    const botao = (o.botao || raiz.querySelector('[data-tuff-gaveta-abrir]')
      || (raiz.parentNode && raiz.parentNode.querySelector('[data-tuff-gaveta-abrir]')));
    const itens = [...raiz.querySelectorAll('.tuff-gaveta-item')];
    const desfazer = [];
    const ouvir = (alvo, tipo, fn, op) => {
      if (!alvo) return;
      alvo.addEventListener(tipo, fn, op);
      desfazer.push(() => alvo.removeEventListener(tipo, fn, op));
    };

    if (botao) {
      botao.setAttribute('aria-expanded', 'false');
      if (lateral && lateral.id) botao.setAttribute('aria-controls', lateral.id);
    }

    function abrir() {
      raiz.classList.add(ABERTA);
      if (botao) botao.setAttribute('aria-expanded', 'true');
      // O foco entra na gaveta. Sem isto, abrir por teclado não leva a lugar nenhum: o menu aparece
      // e o foco continua no botão, atrás do véu.
      const primeiro = itens.find((i) => i.offsetParent !== null) || itens[0];
      if (primeiro) primeiro.focus();
    }

    function fechar(devolverFoco) {
      if (!raiz.classList.contains(ABERTA)) return;
      raiz.classList.remove(ABERTA);
      if (botao) botao.setAttribute('aria-expanded', 'false');
      // E o foco volta para quem abriu. Fechar sem devolver joga o foco para o começo do documento,
      // e quem navega por teclado tem de refazer o caminho inteiro.
      if (devolverFoco && botao) botao.focus();
    }

    ouvir(botao, 'click', () => {
      if (raiz.classList.contains(ABERTA)) fechar(true); else abrir();
    });
    ouvir(veu, 'click', () => fechar(true));

    // Esc no documento, e não na gaveta: o foco pode ter ido para um item, para o véu, ou para
    // lugar nenhum. Escutar só na lateral perderia os dois últimos casos.
    ouvir(document, 'keydown', (e) => {
      if (e.key === 'Escape' && raiz.classList.contains(ABERTA)) { e.preventDefault(); fechar(true); }
    });

    function marcar(alvo) {
      for (const i of itens) i.classList.toggle(ATIVO, i.dataset.alvo === alvo);
      for (const i of itens) {
        if (i.dataset.alvo === alvo) i.setAttribute('aria-current', 'true');
        else i.removeAttribute('aria-current');
      }
    }

    for (const item of itens) {
      ouvir(item, 'click', () => {
        const alvo = item.dataset.alvo && raiz.querySelector(`#${CSS.escape(item.dataset.alvo)}`);
        if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
        marcar(item.dataset.alvo);
        // Fecha só quando ela está em modo gaveta. Persistente, ela responde "onde eu estou", e
        // fechá-la apagaria a resposta no momento em que a pessoa acabou de perguntar.
        if (raiz.classList.contains(ABERTA)) fechar(false);
      });
    }

    // ── Onde a pessoa está ────────────────────────────────────────────────────
    //
    // A lateral acompanha a rolagem, e não só o clique. Sem isto ela mente depois do primeiro
    // gesto de rolar: marca a última seção clicada enquanto a tela mostra outra.
    let observador = null;
    const alvos = itens
      .map((i) => i.dataset.alvo && raiz.querySelector(`#${CSS.escape(i.dataset.alvo)}`))
      .filter(Boolean);
    if (alvos.length && typeof IntersectionObserver === 'function') {
      const visiveis = new Set();
      observador = new IntersectionObserver((entradas) => {
        for (const e of entradas) {
          if (e.isIntersecting) visiveis.add(e.target); else visiveis.delete(e.target);
        }
        // A de cima entre as visíveis, e não a primeira que o observador relatou: rolando para
        // trás, a ordem dos eventos é a inversa da ordem na tela.
        let topo = null;
        for (const alvo of alvos) if (visiveis.has(alvo)) { topo = alvo; break; }
        if (topo) marcar(topo.id);
      }, {
        root: corpo && corpo.scrollHeight > corpo.clientHeight ? corpo : null,
        // A faixa de cima: uma seção conta como "onde estou" quando chega ao terço superior, que é
        // onde os olhos estão. Com `0px` a marcação troca cedo demais e fica trocando sozinha.
        rootMargin: '0px 0px -66% 0px',
      });
      for (const alvo of alvos) observador.observe(alvo);
    }

    return {
      abrir,
      fechar: () => fechar(false),
      destruir() {
        if (observador) observador.disconnect();
        for (const f of desfazer) f();
      },
    };
  }

  window.TuffGaveta = { ligar };
})();

(function () {

  // ── O nome de arquivo ───────────────────────────────────────────────────────
  //
  //     TuffNome.desenhar(el, nome, { linhas: 2 })
  //
  // Escreve o nome com um `<wbr>` em cada ponto onde ele pode quebrar: depois de `-`, `_` e espaço,
  // e antes do `.`, para a extensão descer inteira ("bliss-at-night" / ".jpg"). O elemento leva
  // `overflow-wrap: anywhere`, que só corta dentro de um trecho quando o trecho sozinho é maior
  // que a linha.
  //
  // Quando o nome passa das linhas pedidas, o corte vai para o meio e a extensão fica:
  // "georeferenciamento-ma…final.zip". É ela que separa `versao-1.wav` de `versao-1.transcricao`
  // quando os dois começam iguais. O nome inteiro continua sendo de quem chama (o `title`, o
  // renomear).
  //
  // A medida é de `measureText` sobre a fonte calculada do elemento, num lote por quadro: uma
  // grade de duzentos nomes custa uma leitura de layout, e não uma por nome. O lote espera a fonte
  // do ambiente carregar, porque medir com a fonte de reserva cortaria no lugar errado.
  //
  // Um nome só é medido de novo quando a caixa dele muda de largura. Quem muda a caixa sem
  // redesenhar o nome (a coluna de uma lista que se arrasta, a janela que alarga) chama
  // `medirAgora(raiz)`, e os nomes de dentro dela voltam ao lote; sem `raiz`, o lote pendente se
  // mede na hora, para quem acabou de desenhar linhas e não quer o corte um quadro depois.

  const QUEBRA_DEPOIS = new Set(['-', '_', ' ', '…']);
  const pendentes = new Set();
  let quadro = 0;
  let pena = null;
  const larguras = new Map();

  /** Os trechos do nome, cada um terminando num ponto onde a linha pode quebrar. */
  function trechos(texto) {
    const out = [];
    let atual = '';
    for (let i = 0; i < texto.length; i++) {
      const c = texto[i];
      if (c === '.' && atual) { out.push(atual); atual = ''; }
      atual += c;
      if (QUEBRA_DEPOIS.has(c)) { out.push(atual); atual = ''; }
    }
    if (atual) out.push(atual);
    return out;
  }

  function fragmento(texto) {
    const f = document.createDocumentFragment();
    const ts = trechos(texto);
    ts.forEach((t, i) => {
      f.appendChild(document.createTextNode(t));
      if (i < ts.length - 1) f.appendChild(document.createElement('wbr'));
    });
    return f;
  }

  function largura(fonte, texto) {
    const chave = fonte + '\u0000' + texto;
    let w = larguras.get(chave);
    if (w === undefined) {
      if (larguras.size > 5000) larguras.clear();
      w = pena.measureText(texto).width;
      larguras.set(chave, w);
    }
    return w;
  }

  /** Quantas linhas o texto ocupa numa caixa de largura `w`, quebrando como o navegador quebra. */
  function linhasDe(texto, fonte, w) {
    let linhas = 1;
    let atual = 0;
    for (const t of trechos(texto)) {
      const lt = largura(fonte, t);
      if (atual + lt <= w) { atual += lt; continue; }
      if (lt <= w) { linhas++; atual = lt; continue; }
      // O trecho é maior que a linha, e só então o `anywhere` corta dentro dele: começa numa linha
      // nova se a atual já tem alguma coisa, e enche caractere a caractere.
      if (atual > 0) { linhas++; atual = 0; }
      for (const c of t) {
        const lc = largura(fonte, c);
        if (atual + lc > w && atual > 0) { linhas++; atual = lc; } else atual += lc;
      }
    }
    return linhas;
  }

  /** O nome cortado no meio, guardando a extensão, no maior tamanho que cabe. */
  function cortado(nome, cabe) {
    const ponto = nome.lastIndexOf('.');
    const ext = ponto > 0 && nome.length - ponto <= 8 ? nome.slice(ponto) : '';
    const base = nome.slice(0, nome.length - ext.length);
    const montar = (k) => base.slice(0, Math.ceil(k / 2)) + '…' + base.slice(base.length - Math.floor(k / 2)) + ext;
    let lo = 0;
    let hi = base.length - 1;
    while (lo < hi) {
      const meio = Math.ceil((lo + hi) / 2);
      if (cabe(montar(meio))) lo = meio; else hi = meio - 1;
    }
    return montar(lo);
  }

  function processar() {
    quadro = 0;
    const lote = [...pendentes].filter((el) => el.isConnected);
    pendentes.clear();
    if (!lote.length) return;
    if (document.fonts && document.fonts.status !== 'loaded') {
      for (const el of lote) pendentes.add(el);
      document.fonts.ready.then(agendar);
      return;
    }
    if (!pena) pena = document.createElement('canvas').getContext('2d');

    // Primeiro todas as leituras, depois todas as escritas: misturar as duas força um layout por
    // elemento.
    // Numa linha só, o `clientWidth` arredondado pode passar da caixa por uma fração, e o
    // `text-overflow` da célula poria a segunda reticência no fim: a medida fica 1 px aquém.
    const medidas = lote.map((el) => {
      const cs = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - (el._tuffNomeLinhas === 1 ? 1 : 0);
      return { el, w, fonte: cs.font };
    });
    for (const { el, w, fonte } of medidas) {
      const nome = el._tuffNome;
      if (!nome || w <= 0) continue;
      const chave = `${w}|${fonte}|${el._tuffNomeLinhas}`;
      if (el._tuffNomeMedida === chave && el._tuffNomeVisto != null) continue;
      el._tuffNomeMedida = chave;
      pena.font = fonte;
      const cabe = (texto) => linhasDe(texto, fonte, w) <= el._tuffNomeLinhas;
      const alvo = cabe(nome) ? nome : cortado(nome, cabe);
      if (alvo !== el._tuffNomeVisto) {
        el.replaceChildren(fragmento(alvo));
        el._tuffNomeVisto = alvo;
      }
    }
  }

  function agendar() {
    if (!quadro) quadro = requestAnimationFrame(processar);
  }

  /**
   * Escreve `nome` em `el`, quebrando nos separadores, e corta no meio no quadro seguinte se ele
   * passar de `op.linhas` (2 por padrão). Chamar de novo com o mesmo nome não refaz nada.
   */
  function desenhar(el, nome, op) {
    if (!el) return;
    // Como o `textContent`, que escreve vazio quando recebe `undefined`: um item sem nome desenha o
    // resto da linha em vez de interromper quem o chamou.
    nome = nome == null ? '' : String(nome);
    const linhas = (op && op.linhas) || 2;
    if (el._tuffNome === nome && el._tuffNomeLinhas === linhas && el.firstChild) return;
    el._tuffNome = nome;
    el._tuffNomeLinhas = linhas;
    el._tuffNomeVisto = nome;
    el._tuffNomeMedida = null;
    el.dataset.tuffNome = '';
    el.replaceChildren(fragmento(nome));
    pendentes.add(el);
    agendar();
  }

  /** Mede já o lote pendente e, com `raiz`, de novo os nomes desenhados dentro dela. */
  function medirAgora(raiz) {
    if (raiz) for (const el of raiz.querySelectorAll('[data-tuff-nome]')) pendentes.add(el);
    if (!pendentes.size) return;
    if (quadro) { cancelAnimationFrame(quadro); quadro = 0; }
    processar();
  }

  /** Se o corte escondeu parte do nome, que então cabe ao `title` de quem chama. */
  const cortou = (el) => !!el && el._tuffNome != null && el._tuffNomeVisto !== el._tuffNome;

  window.TuffNome = { desenhar, medirAgora, cortou };
})();

// ─── O ícone de arquivo ──────────────────────────────────────────────────────────────────────────
//
//     TuffArquivo.svg(tipo, { ext, glifo, cheia })   devolve o <svg> como texto
//     TuffArquivo.svg('app', { cor, icone, material, selo, previa })   o tipo que um app cria
//
// Um arquivo é conteúdo da pessoa, e o ícone dele tem cor: a folha clara, o glifo do tipo na cor
// dele no meio, e a extensão num selo colorido no canto (o `DESIGN.md`, "Ícones de arquivo"). Os
// matizes têm a mesma luminosidade, e o glifo carrega o tipo junto com a cor, para quem não
// distingue os matizes.
//
// É texto, e não um elemento, porque quem desenha guarda o nó pronto e o clona, e porque a janela
// do Comprimido usa o mesmo desenho como `data:` na barra de tarefas. A pasta lê os tokens
// `--ds-pasta-*` por `style`, e por isso acompanha a cor de destaque quando o `<svg>` está no
// documento; num `data:` ela cai no azul padrão.
//
// O glifo mora na metade de cima da folha e o selo na de baixo, e um não cobre o outro. O selo some
// num contêiner `.tuff-arquivo-p`: em 20 px a extensão não se lê, e o glifo volta ao meio da folha e
// basta sozinho, porque cada tipo tem o seu (o PDF, o laço; o arquivo sem tipo, a folha limpa). O
// zíper do comprimido não se move, porque ele sai da borda de cima. Uma extensão de mais de quatro
// letras fica sem selo.

(function () {

  const NS = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"';
  const FOLHA = '#dedede';
  const DOBRA = '#a4a4a4';
  const CAMINHO_DA_FOLHA = 'M12.5 4H29l9 9v28.5a2.5 2.5 0 0 1-2.5 2.5h-23a2.5 2.5 0 0 1-2.5-2.5v-35A2.5 2.5 0 0 1 12.5 4Z';
  const CAMINHO_DA_DOBRA = 'M29 4v6.5a2.5 2.5 0 0 0 2.5 2.5H38Z';
  const SILHUETA = `${CAMINHO_DA_FOLHA} ${CAMINHO_DA_DOBRA}`;
  // O fundo da família dos ícones de app (`src/utils/composicao-de-icone.ts`), sob o material
  // enquanto ele não chega ou quando não chega.
  const MATERIAL_DA_FAMILIA = '#15171c';

  // O traço escreve a cor em `style`, e não no atributo, porque o atributo não lê `var()`, e a
  // gravura da pasta é um token.
  const traco = (cor, d, w) =>
    `<path d="${d}" fill="none" style="stroke:${cor}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

  // O glifo de cada tipo, desenhado no quadro de 48 na cor que vem por parâmetro.
  const GLIFOS = {
    linhas:   (c) => traco(c, 'M16.5 22h15M16.5 27.5h15M16.5 33h10', 2.6),
    laco:     (c) => `<g transform="translate(24 28) scale(2.7) translate(-8 -9.2)">` +
                     traco(c, 'M5.25 12.25c1.1-1.4 2.3-3.6 2.45-5.3.05-.75-.75-.85-.85-.15-.25 1.75 1.85 3.9 3.65 4.4.75.2.85-.55.15-.75-1.4-.4-3.6.1-5.4 1.8z', 1.05) + '</g>',
    nada:     () => '',
    imagem:   (c) => `<circle cx="19.5" cy="22" r="2.8" fill="${c}"/><path d="M14.5 37l6.5-8 4.5 5 3.2-3.6 5.3 6.6Z" fill="${c}"/>`,
    video:    (c) => `<path d="M20 21v14l11.5-7Z" fill="${c}"/>`,
    audio:    (c) => traco(c, 'M22.5 34V21.5l9-2.2V31', 2.4) +
                     `<circle cx="19.8" cy="34" r="3" fill="${c}"/><circle cx="28.8" cy="31" r="3" fill="${c}"/>`,
    zip:      (c) => `<path d="M22 4h4v3h-4zM24 7h4v3h-4zM22 10h4v3h-4zM24 13h4v3h-4zM22 16h4v3h-4z" fill="${c}"/>` +
                     `<rect x="21.5" y="21" width="7" height="9.5" rx="2" fill="none" stroke="${c}" stroke-width="2.2"/>`,
    codigo:   (c) => traco(c, 'M19.5 23l-5 5 5 5M28.5 23l5 5-5 5M25.5 21l-3 14', 2.4),
    planilha: (c) => `<rect x="15.5" y="20.5" width="17" height="15" rx="1.5" fill="none" stroke="${c}" stroke-width="2"/>` +
                     traco(c, 'M15.5 25.5h17M15.5 30.5h17M21.5 20.5v15', 2),
    quadro:   (c) => `<rect x="15" y="20" width="18" height="12" rx="1.5" fill="none" stroke="${c}" stroke-width="2.2"/>` +
                     traco(c, 'M24 32v4.5M20 37h8', 2.2),
  };

  // O tipo: a tinta do glifo, a cor do selo (o branco da extensão passa de 5,6:1 sobre ela) e o glifo.
  const TIPOS = {
    pdf:          { tinta: '#ab413a', selo: '#a43b35', glifo: 'laco' },
    documento:    { tinta: '#3067b8', selo: '#2a61b1', glifo: 'linhas' },
    planilha:     { tinta: '#0a7e3a', selo: '#057836', glifo: 'planilha' },
    apresentacao: { tinta: '#a44c03', selo: '#9c4700', glifo: 'quadro' },
    imagem:       { tinta: '#087970', selo: '#00736a', glifo: 'imagem' },
    video:        { tinta: '#7652ac', selo: '#714ca6', glifo: 'video' },
    audio:        { tinta: '#9e427b', selo: '#983c75', glifo: 'audio' },
    comprimido:   { tinta: '#7c6702', selo: '#766202', glifo: 'zip' },
    codigo:       { tinta: '#44576b', selo: '#44576b', glifo: 'codigo' },
    outro:        { tinta: '#636363', selo: '#636363', glifo: 'nada' },
  };

  // O glifo gravado na frente das pastas da pessoa, um tom abaixo dela.
  const GRAVURAS = {
    documentos: (c) => traco(c, 'M18.5 25h11M18.5 29.5h11M18.5 34h7', 2.4),
    downloads:  (c) => traco(c, 'M24 23v9.5M19.8 28.5l4.2 4.2 4.2-4.2M18.5 36h11', 2.4),
    musica:     (c) => traco(c, 'M22.5 34.5V24.5l7.5-1.8v9.6', 2.2) +
                       `<circle cx="20.3" cy="34.5" r="2.4" style="fill:${c}"/><circle cx="27.8" cy="32.3" r="2.4" style="fill:${c}"/>`,
    imagens:    (c) => `<circle cx="20" cy="25.5" r="2.2" style="fill:${c}"/><path d="M16.5 35.5l5-6 3.5 3.8 2.5-2.8 4 5Z" style="fill:${c}"/>`,
    videos:     (c) => `<path d="M21 23.5v11l9-5.5Z" style="fill:${c}"/>`,
    casa:       (c) => traco(c, 'M18.5 29.5l5.5-5 5.5 5V36h-11Z', 2.2),
  };

  // As cores da pasta saem dos tokens, com o azul padrão de reserva para quando o `<svg>` vira `data:`.
  const PASTA_FUNDO   = 'var(--ds-pasta-fundo, #327aab)';
  const PASTA_FRENTE  = 'var(--ds-pasta-frente, #6a9ec2)';
  const PASTA_GRAVURA = 'var(--ds-pasta-gravura, #0a456d)';

  function pasta(glifo) {
    const g = GRAVURAS[glifo] ? GRAVURAS[glifo](PASTA_GRAVURA) : '';
    return `<svg class="tuff-arquivo" ${NS}>` +
      `<path d="M5 13a3 3 0 0 1 3-3h10.5l4 4.5H40a3 3 0 0 1 3 3V37a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3Z" style="fill:${PASTA_FUNDO}"/>` +
      `<path d="M5 20a2.5 2.5 0 0 1 2.5-2.5h33A2.5 2.5 0 0 1 43 20v17a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3Z" style="fill:${PASTA_FRENTE}"/>` +
      g + '</svg>';
  }

  // A lixeira é da família da folha: os cinzas dela, a tampa, a alça e três sulcos gravados. A
  // cheia mostra uma folha e uma bola de papel acima da tampa, e o estado se lê pela silhueta.
  const LIXEIRA =
    '<path d="M12 15h24l-2.1 25.6A2.6 2.6 0 0 1 31.3 43H16.7a2.6 2.6 0 0 1-2.6-2.4Z" fill="#dedede"/>' +
    '<path d="M12 15h24l-.45 5H12.45Z" fill="#bdbdbd"/>' +
    '<rect x="8.5" y="10" width="31" height="5" rx="2" fill="#a4a4a4"/>' +
    '<path d="M20 5.5h8a2 2 0 0 1 2 2V10H18V7.5a2 2 0 0 1 2-2Z" fill="#8a8a8a"/>' +
    traco('#a4a4a4', 'M19.4 25l.4 11.5M24 25v11.5M28.6 25l-.4 11.5', 2.2);
  const LIXO =
    '<path d="M10.6 10.5 13.4 1.2l9.4 2.9-2.2 6.4Z" fill="#f2f2f2"/>' +
    '<path d="M13.4 1.2l3.2 1-1.4 2.9Z" fill="#c4c4c4"/>' +
    traco('#c4c4c4', 'M15.6 6.4l4.6 1.4M14.8 8.6l3.6 1.1', 1) +
    '<path d="M28.6 10.5a5.2 5.2 0 1 1 10.1-2.1l-.4 2.1Z" fill="#e2e2e2"/>' +
    traco('#a9a9a9', 'M31.2 6.8l2.3 1.6 2.1-2.4M32.6 3.9l.9 1.6', 1.1);

  function lixeira(cheia) {
    return `<svg class="tuff-arquivo" ${NS}>${cheia ? LIXO : ''}${LIXEIRA}</svg>`;
  }

  const ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

  // O selo: a extensão em branco, no canto de baixo, saindo da folha pela esquerda. A largura
  // segue o número de letras, para o selo de "JS" não ter o tamanho do de "XLSX".
  function selo(ext, cor) {
    const w = 7 + ext.length * 5.7;
    const texto = ext.replace(/[&<>"]/g, (c) => ESCAPE[c]);
    return `<g class="tuff-arquivo-selo"><rect x="2" y="30.6" width="${w.toFixed(1)}" height="12" rx="1.5" fill="${cor}"/>` +
      `<text x="${(2 + w / 2).toFixed(1)}" y="39.4" fill="#ffffff" font-family="'Instrument Sans', system-ui, sans-serif" ` +
      `font-size="8.2" font-weight="700" text-anchor="middle">${texto}</text></g>`;
  }

  // O tipo que um app cria (`opens.proprios` no manifesto), em três formas. Com `material`, o
  // ladrilho do app (`/icon?forma=ladrilho`: o fundo dele cobrindo a caixa e o glifo no centro)
  // preenche a silhueta da folha, e a folha é feita do material do app. A dobra clareia o material,
  // e um fio claro contorna a folha, porque o material da família é quase o `--ds-bg` de Arquivos e
  // da área de trabalho. O recorte é `clip-path: path() view-box`, sem `<clipPath>`: quem desenha
  // clona o `<svg>`, e um id repetido no documento aponta para a primeira cópia, que pode estar numa
  // aba escondida, e aí nenhuma cópia se desenha. Sob o ladrilho fica o fundo da família, que é a
  // folha enquanto a imagem não chega.
  //
  // Com `icone` e sem `material`, a folha clara de sempre, com o ícone num quadrado de 38% do quadro:
  // é o tipo que traz um ícone próprio no manifesto. Nas duas, o selo leva a cor do app e o texto
  // curto dele, e sem texto não há selo. O ícone e o material são URLs da mesma origem; num `data:` o
  // navegador não os carrega. Com `previa`, a miniatura que o arquivo guarda ocupa o quadro no lugar
  // da folha, e o selo fica por cima dela, na cor de `tipo` (um dos `TIPOS`) quando não há `cor`; quem desenha escuta o `error` da `<image>` e volta à
  // folha.
  function doApp({ cor, icone, material, selo: texto, previa, tipo } = {}) {
    const c = /^#[0-9a-f]{6}$/i.test(String(cor || '')) ? cor : (TIPOS[tipo] || TIPOS.outro).selo;
    const href = /^\/[^\s"<>]*$/.test(String(icone || '')) ? icone.replace(/&/g, '&amp;') : '';
    const pano = /^\/[^\s"<>]*$/.test(String(material || '')) ? material.replace(/&/g, '&amp;') : '';
    const foto = /^\/[^\s"<>]*$/.test(String(previa || '')) ? previa.replace(/&/g, '&amp;') : '';
    const t = /^[A-Z0-9]{1,5}$/.test(String(texto || '')) ? texto : '';
    if (foto) {
      return `<svg class="tuff-arquivo tuff-arquivo--previa" ${NS}>` +
        `<image class="tuff-arquivo-previa" href="${foto}" x="4" y="4" width="40" height="40" preserveAspectRatio="xMidYMid meet"/>` +
        (t ? selo(t, c) : '') +
        '</svg>';
    }
    if (pano) {
      return `<svg class="tuff-arquivo tuff-arquivo--app" ${NS}>` +
        `<path d="${SILHUETA}" fill="${MATERIAL_DA_FAMILIA}"/>` +
        `<image class="tuff-arquivo-material" href="${pano}" x="10" y="4" width="28" height="50" ` +
        `style="clip-path: path('${SILHUETA}') view-box"/>` +
        `<path d="${CAMINHO_DA_DOBRA}" fill="#ffffff" fill-opacity=".2"/>` +
        `<path d="${CAMINHO_DA_FOLHA}" fill="none" stroke="#ffffff" stroke-opacity=".24" stroke-width=".8"/>` +
        (t ? selo(t, c) : '') +
        '</svg>';
    }
    return `<svg class="tuff-arquivo" ${NS}>` +
      `<path d="${CAMINHO_DA_FOLHA}" fill="${FOLHA}"/>` +
      `<path d="${CAMINHO_DA_DOBRA}" fill="${DOBRA}"/>` +
      (href ? `<image href="${href}" x="14.9" y="17.3" width="18.2" height="18.2" preserveAspectRatio="xMidYMid meet"/>` : '') +
      (t ? selo(t, c) : '') +
      '</svg>';
  }

  function svg(tipo, opcoes = {}) {
    if (tipo === 'pasta') return pasta(opcoes.glifo);
    if (tipo === 'lixeira') return lixeira(!!opcoes.cheia);
    if (tipo === 'app') return doApp(opcoes);
    const t = TIPOS[tipo] || TIPOS.outro;
    const ext = String(opcoes.ext || '').toUpperCase();
    return `<svg class="tuff-arquivo" ${NS}>` +
      `<path d="${CAMINHO_DA_FOLHA}" fill="${FOLHA}"/>` +
      `<path d="${CAMINHO_DA_DOBRA}" fill="${DOBRA}"/>` +
      (t.glifo === 'zip'
        ? GLIFOS.zip(t.tinta)
        : `<g class="tuff-arquivo-glifo" transform="translate(24 21.5) scale(.82) translate(-24 -28)">${GLIFOS[t.glifo](t.tinta)}</g>`) +
      (ext && ext.length <= 4 ? selo(ext, t.selo) : '') +
      '</svg>';
  }

  // O material que não chegou (o portal fora, o app removido) sai do desenho, e a folha fica no
  // fundo da família: o Chrome pintaria o ícone de imagem quebrada dentro dela. O `error` de uma
  // imagem não sobe, e por isso o ouvinte é de captura, um só para o documento inteiro.
  document.addEventListener('error', (e) => {
    if (e.target?.classList?.contains('tuff-arquivo-material')) e.target.remove();
  }, true);

  window.TuffArquivo = { svg, TIPOS: Object.keys(TIPOS), GRAVURAS: Object.keys(GRAVURAS) };
})();

// ─── As abas ─────────────────────────────────────────────────────────────────────────────────────
//
//     TuffAbas.aba({ titulo, icone, fechavel })   devolve o <button class="tuff-aba">
//     TuffAbas.escolher(aba)                      marca a aba como a ativa da tira dela
//     TuffAbas.titular(aba, titulo, icone)        troca o título e, se vier, o ícone
//     TuffAbas.sujo(aba, sim)                     o ponto de alteração não salva
//     TuffAbas.ligar(tira, { escolher, fechar, reordenar, arrastando })  o clique, o teclado e o arraste
//     TuffAbas.lista(tira)                        a lista das abas, para quem desenha as próprias
//
// As abas moram numa lista dentro da tira (`.tuff-abas-lista`, com `role="tablist"` e `display:
// contents`), e o "+" fica fora dela: um `tablist` só pode ter `tab`, e o leitor de tela contaria o
// "+" como mais uma aba. Quem monta a janela pode inserir a aba antes do "+", e `ligar` a leva para
// dentro da lista. A lista tem a aba ativa no `tabindex` 0 e as outras fora da ordem do Tab, como
// pede o padrão de abas: o Tab entra na tira pela ativa, e as setas andam entre elas. A seta já
// escolhe a aba (ativação automática), porque trocar de aba aqui é barato e não abre nada. Home e
// End vão às pontas, e Delete fecha. Quem guarda o estado é a janela: a tira só avisa qual aba a
// pessoa pediu, e a janela chama `escolher` quando a troca acontece.
//
// O ícone é texto de SVG confiável (o sprite, ou um desenho do próprio ambiente) ou um elemento,
// como o favicon de uma página. Enquanto a aba carrega, a classe `tuff-aba--carregando` troca o
// ícone pelo giro.
//
// Com `reordenar`, arrastar uma aba com o mouse ou a caneta a leva a outro lugar da tira, e
// Ctrl+Shift com as setas faz o mesmo pelo teclado. A ordem da tira é a do DOM, e a aba anda nele
// junto com o ponteiro. Quando o gesto termina com a ordem mudada, `reordenar(abas)` avisa a janela
// com a ordem nova, e a aba arrastada fica escolhida. O segundo argumento é o elemento que andou. O arraste começa depois de 5 px, para um
// clique com a mão tremendo continuar sendo um clique. No toque, a tira rola de lado, e o arraste
// fica de fora.
//
// Uma `.tuff-abas-grupo` na lista é o cabeçalho das abas que vêm depois dela, e quem a põe e diz de
// quem é cada aba é a janela. O arraste a conta como um lugar da tira, então uma aba cabe antes dela
// e depois dela, e o próprio cabeçalho se arrasta. `arrastando(el, sim)` avisa quando o arraste de
// algo começa e termina, para a janela esconder as abas do grupo enquanto o cabeçalho anda.
//
// Com a classe `tuff-abas--coluna`, a tira é uma coluna: as setas para cima e para baixo também
// andam entre as abas, o arraste segue o eixo vertical, e a rolagem também. Quem põe e tira a classe
// é a janela, a qualquer momento.

(function () {

  const FECHAR = '<svg class="tuff-ico" aria-hidden="true"><use href="#ico-close"></use></svg>';

  function icone(alvo, ic) {
    alvo.replaceChildren();
    if (typeof ic === 'string') alvo.innerHTML = ic;
    else if (ic) alvo.append(ic);
    alvo.hidden = !ic;
  }

  function aba({ titulo = '', icone: ic = null, fechavel = true } = {}) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'tuff-aba';
    el.setAttribute('role', 'tab');
    el.setAttribute('aria-selected', 'false');
    el.tabIndex = -1;
    const ico = document.createElement('span');
    ico.className = 'tuff-aba-icone';
    icone(ico, ic);
    const giro = document.createElement('span');
    giro.className = 'tuff-aba-giro';
    const tit = document.createElement('span');
    tit.className = 'tuff-aba-titulo';
    el.append(ico, giro, tit);
    if (fechavel) {
      const f = document.createElement('span');
      f.className = 'tuff-aba-fechar';
      f.title = typeof VsshI18n !== 'undefined' ? VsshI18n.t('tuff.fechar_aba', 'Fechar aba') : 'Fechar aba';
      f.innerHTML = FECHAR;
      el.append(f);
    }
    titular(el, titulo);
    return el;
  }

  function titular(el, titulo, ic) {
    el.querySelector('.tuff-aba-titulo').textContent = titulo;
    el.title = titulo;
    if (ic !== undefined) icone(el.querySelector('.tuff-aba-icone'), ic);
  }

  function sujo(el, sim) {
    let ponto = el.querySelector('.tuff-aba-sujo');
    if (sim && !ponto) {
      ponto = document.createElement('span');
      ponto.className = 'tuff-aba-sujo';
      ponto.title = typeof VsshI18n !== 'undefined' ? VsshI18n.t('tuff.alteracoes_nao_salvas', 'Alterações não salvas') : 'Alterações não salvas';
      const fechar = el.querySelector('.tuff-aba-fechar');
      if (fechar) fechar.before(ponto); else el.append(ponto);
    } else if (!sim && ponto) {
      ponto.remove();
    }
  }

  // A tira é o `.tuff-abas` que rola; a lista é onde as abas moram. Uma aba que chegou direto na
  // tira (inserida antes do "+") entra na lista na hora em que alguém pergunta por ela.
  const tiraDe = (el) => el?.closest?.('.tuff-abas') || null;
  function listaDe(tira) {
    if (!tira) return null;
    let lista = tira.querySelector(':scope > .tuff-abas-lista');
    if (!lista) {
      lista = document.createElement('div');
      lista.className = 'tuff-abas-lista';
      tira.prepend(lista);
    }
    for (const a of [...tira.children]) if (a.classList.contains('tuff-aba')) lista.append(a);
    return lista;
  }
  const emColuna = (tira) => tira.classList.contains('tuff-abas--coluna');
  // O passo de uma seta na tira: -1, 1, ou 0 para a tecla que não anda nela.
  const passoDaTecla = (tira, tecla) => {
    if (tecla === 'ArrowRight' || (tecla === 'ArrowDown' && emColuna(tira))) return 1;
    if (tecla === 'ArrowLeft' || (tecla === 'ArrowUp' && emColuna(tira))) return -1;
    return 0;
  };
  const abasDe = (tira) => [...listaDe(tira).children].filter((c) => c.classList.contains('tuff-aba'));

  function escolher(el) {
    const tira = tiraDe(el);
    if (!tira) return;
    for (const a of abasDe(tira)) {
      const ativa = a === el;
      a.setAttribute('aria-selected', String(ativa));
      a.tabIndex = ativa ? 0 : -1;
    }
    // Rola só a tira, e não com `scrollIntoView`, que rolaria também quem está em volta: a área de
    // trabalho inteira, com a janela encostada na borda da tela.
    const rt = tira.getBoundingClientRect();
    const ra = el.getBoundingClientRect();
    if (emColuna(tira)) {
      const pe = tira.querySelector(':scope > .tuff-aba-nova')?.offsetHeight || 0;
      if (ra.top < rt.top) tira.scrollTop -= rt.top - ra.top;
      else if (ra.bottom > rt.bottom - pe) tira.scrollTop += ra.bottom - (rt.bottom - pe);
      return;
    }
    const nova = tira.querySelector(':scope > .tuff-aba-nova')?.offsetWidth || 0;
    if (ra.left < rt.left) tira.scrollLeft -= rt.left - ra.left;
    else if (ra.right > rt.right - nova) tira.scrollLeft += ra.right - (rt.right - nova);
  }

  /**
   * A lista das abas da tira, já com o papel de `tablist` e o nome da tira ("Abas de Arquivos"), que
   * passa a ela porque é ela que o leitor de tela anuncia. Quem desenha as próprias abas (o
   * Navegador, a janela de um app) as põe aqui, e não direto na tira.
   */
  function lista(tira) {
    const l = listaDe(tira);
    if (!l) return null;
    l.setAttribute('role', 'tablist');
    if (tira.getAttribute('role') === 'tablist') tira.removeAttribute('role');
    for (const at of ['aria-label', 'aria-labelledby']) {
      if (tira.hasAttribute(at)) { l.setAttribute(at, tira.getAttribute(at)); tira.removeAttribute(at); }
    }
    return l;
  }

  function ligar(tira, { escolher: aoEscolher, fechar: aoFechar, reordenar, arrastando } = {}) {
    if (!tira) return;
    const fila = lista(tira);
    new MutationObserver(() => listaDe(tira)).observe(tira, { childList: true });
    const daTira = (a) => a && a.parentElement === fila;
    let arraste = null;
    tira.addEventListener('click', (e) => {
      const a = e.target.closest('.tuff-aba');
      if (!daTira(a)) return;
      if (e.target.closest('.tuff-aba-fechar')) { e.stopPropagation(); aoFechar?.(a); return; }
      aoEscolher?.(a);
    });
    // O botão do meio fecha, como numa aba de navegador.
    tira.addEventListener('auxclick', (e) => {
      const a = e.target.closest('.tuff-aba');
      if (e.button !== 1 || !daTira(a)) return;
      e.preventDefault();
      aoFechar?.(a);
    });
    tira.addEventListener('keydown', (e) => {
      const atual = e.target.closest('.tuff-aba');
      if (!daTira(atual)) return;
      const abas = abasDe(tira);
      const i = abas.indexOf(atual);
      let alvo = null;
      const passo = passoDaTecla(tira, e.key);
      if (passo) alvo = abas[(i + passo + abas.length) % abas.length];
      else if (e.key === 'Home') alvo = abas[0];
      else if (e.key === 'End') alvo = abas[abas.length - 1];
      else if (e.key === 'Delete' && aoFechar) {
        e.preventDefault();
        const vizinha = abas[i + 1] || abas[i - 1];
        aoFechar(atual);
        if (!atual.isConnected) vizinha?.focus();
        return;
      }
      if (!alvo) return;
      e.preventDefault();
      aoEscolher?.(alvo);
      alvo.focus();
    });

    if (!reordenar) return;
    tira.addEventListener('keydown', (e) => {
      const atual = e.target.closest('.tuff-aba');
      if (!daTira(atual) || !e.ctrlKey || !e.shiftKey) return;
      const passo = passoDaTecla(tira, e.key);
      if (!passo) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const abas = abasDe(tira);
      const vizinha = abas[abas.indexOf(atual) + passo];
      if (!vizinha) return;
      if (passo < 0) vizinha.before(atual); else vizinha.after(atual);
      atual.focus();
      reordenar(abasDe(tira), atual);
    }, true);
    tira.addEventListener('pointerdown', (e) => {
      const a = e.target.closest('.tuff-aba, .tuff-abas-grupo');
      if (e.button !== 0 || e.pointerType === 'touch' || !daTira(a) || e.target.closest('.tuff-aba-fechar')) return;
      arraste = { aba: a, x: e.clientX, y: e.clientY, id: e.pointerId, andou: false, antes: [...fila.children] };
    });
    tira.addEventListener('pointermove', (e) => {
      if (!arraste || e.pointerId !== arraste.id) return;
      if (!arraste.andou) {
        if (Math.abs(emColuna(tira) ? e.clientY - arraste.y : e.clientX - arraste.x) < 5) return;
        arraste.andou = true;
        arraste.aba.classList.add('tuff-aba--arrastando');
        arrastando?.(arraste.aba, true);
        // Com a captura na tira, o clique que fecha o gesto cai nela, e não numa aba: quem escolhe
        // a aba arrastada é o fim do gesto.
        tira.setPointerCapture?.(e.pointerId);
      }
      // A aba vai para antes da primeira outra cujo meio fica à direita do ponteiro, e para o fim
      // da lista (antes do "+") quando não há nenhuma. Na coluna vale o meio da altura, e uma aba
      // que divide a linha com outras (as fixadas) conta pelo meio da largura.
      const outras = [...fila.children].filter((x) => x !== arraste.aba && x.getClientRects().length);
      const coluna = emColuna(tira);
      const ref = outras.find((x) => {
        const r = x.getBoundingClientRect();
        if (!coluna) return e.clientX < r.left + r.width / 2;
        if (e.clientY < r.top) return true;
        if (e.clientY >= r.bottom) return false;
        return r.width < tira.clientWidth / 2 ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2;
      });
      if (ref && arraste.aba.nextElementSibling !== ref) fila.insertBefore(arraste.aba, ref);
      else if (!ref && fila.lastElementChild !== arraste.aba) fila.append(arraste.aba);
    });
    const soltar = (e) => {
      if (!arraste || e.pointerId !== arraste.id) return;
      const { aba, andou, antes } = arraste;
      arraste = null;
      if (!andou) return;
      aba.classList.remove('tuff-aba--arrastando');
      arrastando?.(aba, false);
      if ([...fila.children].some((x, i) => x !== antes[i])) reordenar(abasDe(tira), aba);
      if (aba.classList.contains('tuff-aba')) aoEscolher?.(aba);
    };
    tira.addEventListener('pointerup', soltar);
    tira.addEventListener('pointercancel', soltar);
  }

  window.TuffAbas = { aba, escolher, titular, sujo, ligar, lista };
})();

// ─── As guias ────────────────────────────────────────────────────────────────────────────────────
//
//     TuffGuias.ligar(tira, aoEscolher)   o clique e o teclado de uma `.tuff-guias`
//     TuffGuias.escolher(tira, guia)      marca a guia como atual, sem avisar
//
// A guia atual é a única no Tab (`tabindex="0"`); as setas andam entre as guias e já as escolhem,
// e Home e End vão às pontas, como no padrão de abas do WAI-ARIA. Quem desenha o painel é quem
// chamou: `aoEscolher(guia)` recebe o botão, e o `data-guia` dele diz qual página é.

(function () {
  const guiasDe = (tira) => [...tira.querySelectorAll('.tuff-guia')];

  function escolher(tira, guia) {
    for (const g of guiasDe(tira)) {
      const atual = g === guia;
      g.setAttribute('aria-selected', String(atual));
      g.tabIndex = atual ? 0 : -1;
    }
  }

  function ligar(tira, aoEscolher) {
    const atual = guiasDe(tira).find((g) => g.getAttribute('aria-selected') === 'true') || guiasDe(tira)[0];
    if (atual) escolher(tira, atual);
    const ir = (guia) => {
      if (!guia || guia.getAttribute('aria-selected') === 'true') return;
      escolher(tira, guia);
      aoEscolher?.(guia);
    };
    tira.addEventListener('click', (e) => ir(e.target.closest('.tuff-guia')));
    tira.addEventListener('keydown', (e) => {
      const guias = guiasDe(tira);
      const i = guias.indexOf(document.activeElement);
      if (i < 0) return;
      const alvo = { ArrowRight: guias[(i + 1) % guias.length], ArrowLeft: guias[(i - 1 + guias.length) % guias.length],
        Home: guias[0], End: guias[guias.length - 1] }[e.key];
      if (!alvo) return;
      e.preventDefault();
      alvo.focus();
      ir(alvo);
    });
  }

  window.TuffGuias = { ligar, escolher };
})();

// ─── A trilha, a barra de menus e a moldura ──────────────────────────────────────────────────────
//
// As três abrem o menu do ambiente, e não um desenhado aqui: o cabeçalho de `tuff.css` diz por
// quê. No shell, o menu é o `ContextMenu`. Num app, o mesmo menu chega pela ponte, em
// `vssh.dialogos.menuDeContexto`, que leva dados e devolve o id do item escolhido. Os itens têm a
// forma do `ContextMenu` (`label`, `key`, `icon`, `checked`, `disabled`, `separator`, `submenu`,
// `action`); para a ponte, cada ação fica guardada aqui sob um id, e é chamada quando o id volta.

(function () {

  function menuDoAmbiente(itens, x, y, { aoFechar, teclado = false, aoLado } = {}) {
    if (typeof ContextMenu !== 'undefined') {
      ContextMenu.show(itens, x, y, () => aoFechar?.(), { teclado, aoLado });
      return;
    }
    const dialogos = window.vssh?.dialogos;
    if (typeof dialogos?.menuDeContexto !== 'function') { aoFechar?.(); return; }
    const acoes = new Map();
    const paraPonte = (lista) => lista.map((it) => {
      if (it.separator) return { separator: true };
      if (it.header) return { header: it.header };
      const id = 'tuff-' + acoes.size;
      acoes.set(id, it.action);
      const { label, icon, checked, disabled, danger } = it;
      return { id, label, icon, checked, disabled, danger, ...(it.submenu ? { submenu: paraPonte(it.submenu) } : {}) };
    });
    Promise.resolve(dialogos.menuDeContexto(x, y, paraPonte(itens))).catch(() => null).then((id) => {
      aoFechar?.();
      acoes.get(id)?.();
    });
  }

  // ─── A trilha ───────────────────────────────────────────────────────────────────────────────────
  //
  //     TuffTrilha.desenhar(nav, partes, { aoCriar })
  //
  // `partes` é o caminho, da raiz ao lugar atual: `{ rotulo, titulo, ir }`. A última é o lugar
  // atual e não tem clique; nas outras, `ir()` leva até ela. `aoCriar(el, parte)` recebe o
  // elemento de cada parte desenhada, para quem precisa ligar mais coisa nele (Arquivos liga a
  // zona de drop).
  //
  // Quando o caminho não cabe, as partes recolhem num "…" a partir da segunda, a mais perto da
  // raiz primeiro. A primeira fica enquanto der, porque é o ponto de partida, e recolhe por último;
  // a atual nunca recolhe. O "…" abre as recolhidas no menu do ambiente. A trilha se recompõe
  // quando a largura dela muda, e numa trilha escondida (largura zero) ela desenha tudo e espera.

  const SEP = '<svg class="tuff-trilha-sep" aria-hidden="true"><use href="#ico-arrow-right"></use></svg>';

  const vigia = typeof ResizeObserver === 'function'
    ? new ResizeObserver((entradas) => {
      for (const { target } of entradas) {
        if (target._tuffTrilha && target.clientWidth !== target._tuffTrilha.largura) compor(target);
      }
    })
    : null;

  function desenhar(nav, partes, opcoes = {}) {
    if (!nav) return;
    if (!nav._tuffTrilha) vigia?.observe(nav);
    nav._tuffTrilha = { partes, opcoes, largura: -1 };
    compor(nav);
  }

  function compor(nav) {
    const estado = nav._tuffTrilha;
    const n = estado.partes.length;
    // `k` é quantas partes recolhem. Até `n - 2` são as do meio; com `n - 1`, a primeira também.
    for (let k = 0; ; k++) {
      const atual = montar(nav, estado, k);
      // A parte atual encolhe por CSS, e encolhida ela esconderia o aperto que esta conta mede.
      if (atual) atual.style.flexShrink = '0';
      const cabe = nav.scrollWidth <= nav.clientWidth;
      if (atual) atual.style.flexShrink = '';
      if (cabe || nav.clientWidth === 0 || k >= n - 1) break;
    }
    estado.largura = nav.clientWidth;
  }

  function montar(nav, { partes, opcoes }, k) {
    const n = partes.length;
    const recolhe = (i) => i < n - 1 && (k > n - 2 || (i >= 1 && i <= k));
    const recolhidas = partes.filter((_, i) => recolhe(i));
    const els = [];
    let atual = null;
    partes.forEach((p, i) => {
      if (!recolhe(i)) {
        const el = parte(p, i === n - 1, opcoes);
        if (i === n - 1) atual = el;
        els.push(el);
      } else if (p === recolhidas[0]) {
        els.push(mais(recolhidas));
      }
    });
    nav.replaceChildren();
    els.forEach((el, i) => {
      if (i) nav.insertAdjacentHTML('beforeend', SEP);
      nav.append(el);
    });
    return atual;
  }

  function parte(p, atual, opcoes) {
    const el = document.createElement(atual ? 'span' : 'button');
    el.className = atual ? 'tuff-trilha-parte tuff-trilha-atual' : 'tuff-trilha-parte';
    el.textContent = p.rotulo;
    if (p.titulo) el.title = p.titulo;
    if (atual) {
      el.setAttribute('aria-current', 'page');
    } else {
      el.type = 'button';
      el.addEventListener('click', () => p.ir?.());
    }
    opcoes.aoCriar?.(el, p);
    return el;
  }

  function mais(recolhidas) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tuff-trilha-parte';
    b.textContent = '…';
    b.title = recolhidas.map((p) => p.rotulo).join(' / ');
    b.setAttribute('aria-label', typeof VsshI18n !== 'undefined' ? VsshI18n.t('tuff.caminho_recolhido', 'Caminho recolhido') : 'Caminho recolhido');
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', (e) => {
      const r = b.getBoundingClientRect();
      b.setAttribute('aria-expanded', 'true');
      menuDoAmbiente(recolhidas.map((p) => ({ label: p.rotulo, action: () => p.ir?.() })), r.left, r.bottom + 2, {
        teclado: e.detail === 0,
        aoFechar: () => b.setAttribute('aria-expanded', 'false'),
      });
    });
    return b;
  }

  window.TuffTrilha = { desenhar };

  // ─── A barra de menus ───────────────────────────────────────────────────────────────────────────
  //
  //     TuffMenus.ligar(barra, { menus, raiz })
  //
  // A barra é um `<nav class="tuff-menus">` com um `<button>` por menu, cada um com
  // `data-menu="<nome>"` e, quando tem letra de atalho, `data-tecla="<letra>"`. `menus` dá os
  // itens de cada menu na hora de abrir, `{ arquivo: () => itens }`, e é na hora de abrir que
  // "Copiar" sabe se há seleção. `raiz` é onde o Alt é escutado, em geral a janela inteira; sem
  // ela, a própria barra.
  //
  // O teclado é o de uma barra de menus. As setas andam entre os rótulos, e Enter, Espaço e a seta
  // para baixo abrem o menu; com um menu aberto, as setas para os lados passam ao vizinho. Alt mais
  // a letra abre o menu dela, e o Alt sozinho, apertado e solto, leva o foco ao rótulo. Uma tecla
  // que alguém dentro da janela já tratou (`defaultPrevented`) fica com ele: o terminal manda o Alt
  // mais a letra ao programa, como manda qualquer outra tecla.
  //
  // O clique no rótulo não tira o foco de onde ele está, e o menu que fecha sem levar o foco a
  // lugar nenhum o devolve a quem o tinha antes: a ação "Salvar" age no texto que a pessoa estava
  // editando, e o cursor continua lá depois dela.

  function sublinhar(b, tecla) {
    const texto = b.textContent;
    const i = texto.toLowerCase().indexOf(tecla.toLowerCase());
    if (i < 0) return;
    const s = document.createElement('span');
    s.className = 'tuff-menus-tecla';
    s.textContent = texto[i];
    b.replaceChildren(texto.slice(0, i), s, texto.slice(i + 1));
  }

  const perdido = (el) => !el || el === document.body
    || !!el.closest?.('#vssh-context-menu, #vssh-context-submenu');

  function ligar(barra, { menus = {}, raiz = barra } = {}) {
    if (!barra) return;
    barra.setAttribute('role', 'menubar');
    const rotulos = () => [...barra.querySelectorAll(':scope > button[data-menu]')];
    rotulos().forEach((b, i) => {
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.setAttribute('aria-haspopup', 'menu');
      b.setAttribute('aria-expanded', 'false');
      b.tabIndex = i ? -1 : 0;
      if (b.dataset.tecla) {
        b.setAttribute('aria-keyshortcuts', 'Alt+' + b.dataset.tecla.toUpperCase());
        sublinhar(b, b.dataset.tecla);
      }
    });

    let aberto = null;     // o rótulo cujo menu está na tela
    let focoAntes = null;  // quem tinha o foco antes do primeiro menu abrir
    let voltarPara = null; // quem tinha o foco antes de o Alt sozinho trazê-lo à barra
    let soAlt = false;     // o Alt foi apertado sem outra tecla, até agora

    function voltar() {
      if (voltarPara?.isConnected) voltarPara.focus();
      voltarPara = null;
    }

    function marcar(b) {
      for (const r of rotulos()) r.tabIndex = r === b ? 0 : -1;
    }

    function abrir(b, teclado) {
      const itens = menus[b.dataset.menu]?.();
      if (!itens?.length) return;
      if (!aberto) focoAntes = document.activeElement;
      else if (aberto !== b) aberto.setAttribute('aria-expanded', 'false');
      aberto = b;
      marcar(b);
      b.setAttribute('aria-expanded', 'true');
      const r = b.getBoundingClientRect();
      menuDoAmbiente(itens, r.left, r.bottom, {
        teclado,
        aoLado: (d) => abrir(vizinho(b, d), true),
        aoFechar: () => {
          if (aberto !== b) return;
          aberto = null;
          b.setAttribute('aria-expanded', 'false');
          if (perdido(document.activeElement) && focoAntes?.isConnected) focoAntes.focus();
          focoAntes = null;
        },
      });
    }

    function vizinho(b, d) {
      const lista = rotulos();
      return lista[(lista.indexOf(b) + d + lista.length) % lista.length];
    }

    barra.addEventListener('mousedown', (e) => {
      const b = e.target.closest('button[data-menu]');
      if (!b || e.button !== 0) return;
      e.preventDefault();
      // O menu deste rótulo já fechou neste mesmo aperto, pelo clique fora dele, e o aperto que o
      // fecha não o reabre.
      if (aberto !== b) abrir(b, false);
    });
    barra.addEventListener('mouseover', (e) => {
      const b = e.target.closest('button[data-menu]');
      if (b && aberto && aberto !== b) abrir(b, false);
    });
    // O clique sem ponteiro (Enter ou Espaço no rótulo, ou um leitor de tela) chega com `detail` 0.
    barra.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-menu]');
      if (b && e.detail === 0) abrir(b, true);
    });
    barra.addEventListener('keydown', (e) => {
      const b = e.target.closest('button[data-menu]');
      if (!b) return;
      const lista = rotulos();
      let alvo = null;
      if (e.key === 'ArrowRight') alvo = vizinho(b, 1);
      else if (e.key === 'ArrowLeft') alvo = vizinho(b, -1);
      else if (e.key === 'Home') alvo = lista[0];
      else if (e.key === 'End') alvo = lista[lista.length - 1];
      else if (e.key === 'ArrowDown') { e.preventDefault(); abrir(b, true); return; }
      else if (e.key === 'Escape' && voltarPara) { e.preventDefault(); voltar(); return; }
      if (!alvo) return;
      e.preventDefault();
      marcar(alvo);
      alvo.focus();
    });

    raiz.addEventListener('keydown', (e) => {
      if (e.key === 'Alt') {
        soAlt = !e.ctrlKey && !e.metaKey && !e.shiftKey;
        barra.classList.add('tuff-menus--alt');
        return;
      }
      soAlt = false;
      if (!e.altKey) barra.classList.remove('tuff-menus--alt');
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      const b = rotulos().find((r) => r.dataset.tecla && e.code === 'Key' + r.dataset.tecla.toUpperCase());
      if (!b) return;
      e.preventDefault();
      barra.classList.remove('tuff-menus--alt');
      abrir(b, true);
    });
    raiz.addEventListener('keyup', (e) => {
      if (e.key !== 'Alt') return;
      barra.classList.remove('tuff-menus--alt');
      if (!soAlt) return;
      soAlt = false;
      if (barra.contains(document.activeElement)) { voltar(); return; }
      voltarPara = document.activeElement;
      (rotulos().find((r) => r.tabIndex === 0) || rotulos()[0])?.focus();
    });
    raiz.addEventListener('mousedown', () => { soAlt = false; }, true);
    // Um Alt+Tab do sistema leva o foco embora antes do `keyup` do Alt, e o sublinhado ficaria.
    raiz.addEventListener('focusout', (e) => {
      if (raiz.contains(e.relatedTarget)) return;
      soAlt = false;
      barra.classList.remove('tuff-menus--alt');
    });
  }

  window.TuffMenus = { ligar };

  // ─── A moldura de app ───────────────────────────────────────────────────────────────────────────
  //
  //     TuffApp.ligar(raiz, { aoMudarForma, mais })
  //       devolve { forma, abrirGaveta, fecharGaveta, abrirPainel, fecharPainel, destruir }
  //
  // A disposição das regiões é do CSS (`.tuff-app` em `tuff.css`). Daqui vem o comportamento:
  // abrir e fechar a gaveta e o painel, levar o foco para dentro deles e devolvê-lo a quem os
  // abriu, fechar no Esc, e montar o "Mais" com os botões da barra que a forma compacta escondeu.
  // A forma corrente fica em `data-forma` na raiz (`compacta`, `media` ou `ampla`), e
  // `aoMudarForma(forma)` avisa quando ela vira.
  //
  // Os gatilhos são atributos, e valem para o que nascer depois na moldura: `data-tuff-app-gaveta`
  // abre a lateral, `data-tuff-app-painel` alterna o painel, `data-tuff-app-voltar` e
  // `data-tuff-app-fechar` o fecham, e `data-tuff-app-mais` abre o menu. O menu leva os botões de
  // `data-prioridade="baixa"` da barra que não estão na tela, com o rótulo e o ícone deles, e o
  // item chama o `click()` do botão; `mais()` acrescenta itens no fim. Selecionar um item do miolo
  // é do app, que chama `abrirPainel(item)`, e o foco volta ao item quando o painel fecha.
  //
  // O painel aberto por cima de outra região leva o foco na compacta, onde o miolo saiu da tela, e
  // quando quem abriu foi o botão do painel. Na média, aberto pela seleção, ele deixa o foco no
  // item, e a pessoa continua andando pela lista com o detalhe ao lado. Na compacta, a gaveta e o
  // painel são a tela inteira, e o que fica atrás deles ganha `inert`: a tabulação não cai numa
  // região coberta. Uma mudança de forma fecha os dois, porque o que estava aberto por cima de
  // outra região não tem para onde ir na forma nova.

  // Uma moldura ligada ainda escondida não tem largura, e nasce ampla; a medida da primeira vez que
  // ela aparece dá a forma de verdade.
  const formaDe = (largura) => (largura < 600 ? 'compacta' : largura < 840 ? 'media' : 'ampla');
  const FOCAVEL = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  const GATILHO = '[data-tuff-app-gaveta], [data-tuff-app-painel], [data-tuff-app-voltar], [data-tuff-app-fechar], [data-tuff-app-mais]';
  const GAVETA = 'tuff-app--gaveta-aberta';
  const PAINEL = 'tuff-app--painel-aberto';

  function ligarApp(raiz, opcoes = {}) {
    if (!raiz) return { forma: () => 'ampla', abrirGaveta() {}, fecharGaveta() {}, abrirPainel() {}, fecharPainel() {}, destruir() {} };
    const regiao = (classe) => [...raiz.children].find((el) => el.classList.contains(classe)) || null;
    const lateral = regiao('tuff-app-lateral');
    const painel = regiao('tuff-app-painel');
    const barra = regiao('tuff-app-barra');
    let veu = regiao('tuff-app-veu');
    if (!veu && lateral) {
      veu = document.createElement('div');
      veu.className = 'tuff-app-veu';
      raiz.insertBefore(veu, lateral);
    }
    if (painel && !painel.hasAttribute('tabindex')) painel.tabIndex = -1;

    const desfazer = [];
    const ouvir = (alvo, tipo, fn, captura = false) => {
      if (!alvo) return;
      alvo.addEventListener(tipo, fn, captura);
      desfazer.push(() => alvo.removeEventListener(tipo, fn, captura));
    };
    const visivel = (el) => el.getClientRects().length > 0;
    // Os gatilhos desta moldura, e não os de uma moldura aninhada no painel dela.
    const gatilhos = (atributo) => [...raiz.querySelectorAll(`[${atributo}]`)].filter((b) => b.closest('.tuff-app') === raiz);
    const marcar = (atributo, aberto) => {
      for (const b of gatilhos(atributo)) b.setAttribute('aria-expanded', String(aberto));
    };
    const focar = (el) => { if (el && el.isConnected) el.focus({ preventScroll: true }); };

    let forma = formaDe(raiz.clientWidth || Infinity);
    let origemDaGaveta = null;
    let origemDoPainel = null;
    const inertes = new Set();
    raiz.dataset.forma = forma;

    for (const b of gatilhos('data-tuff-app-gaveta')) {
      if (lateral?.id) b.setAttribute('aria-controls', lateral.id);
      const nome = lateral?.getAttribute('aria-label');
      if (nome && !b.hasAttribute('aria-label') && !b.textContent.trim()) b.setAttribute('aria-label', nome);
    }
    for (const b of gatilhos('data-tuff-app-painel')) if (painel?.id) b.setAttribute('aria-controls', painel.id);
    for (const b of gatilhos('data-tuff-app-mais')) b.setAttribute('aria-haspopup', 'menu');
    marcar('data-tuff-app-gaveta', false);
    marcar('data-tuff-app-painel', raiz.classList.contains(PAINEL));
    marcar('data-tuff-app-mais', false);

    // O que fica coberto na compacta: tudo menos a gaveta aberta (e o véu dela), ou tudo menos o
    // painel aberto. A moldura só desfaz o `inert` que ela mesma pôs.
    function cobrir() {
      let fica = null;
      if (forma === 'compacta' && raiz.classList.contains(GAVETA)) fica = [lateral, veu];
      else if (forma === 'compacta' && raiz.classList.contains(PAINEL)) fica = [painel];
      for (const el of [...raiz.children]) {
        const cobre = !!fica && !fica.includes(el);
        if (cobre && !el.inert) { el.inert = true; inertes.add(el); }
        if (!cobre && inertes.has(el)) { el.inert = false; inertes.delete(el); }
      }
    }

    function abrirGaveta(origem) {
      if (!lateral || forma !== 'compacta' || raiz.classList.contains(GAVETA)) return;
      origemDaGaveta = origem || gatilhos('data-tuff-app-gaveta').find(visivel) || null;
      raiz.classList.add(GAVETA);
      marcar('data-tuff-app-gaveta', true);
      cobrir();
      // O foco entra no lugar atual, que é a resposta a "onde estou"; sem ele, no primeiro item.
      const atual = lateral.querySelector('[aria-current="true"], [aria-current="page"]');
      focar(atual && visivel(atual) ? atual : [...lateral.querySelectorAll(FOCAVEL)].find(visivel));
    }

    function fecharGaveta(devolverFoco) {
      if (!raiz.classList.contains(GAVETA)) return;
      raiz.classList.remove(GAVETA);
      marcar('data-tuff-app-gaveta', false);
      cobrir();
      if (devolverFoco) focar(origemDaGaveta);
      origemDaGaveta = null;
    }

    function abrirPainel(origem, levarFoco = forma === 'compacta') {
      if (!painel) return;
      if (origem) origemDoPainel = origem;
      raiz.classList.add(PAINEL);
      marcar('data-tuff-app-painel', true);
      cobrir();
      if (levarFoco && forma !== 'ampla') focar(painel);
    }

    function fecharPainel(devolverFoco) {
      if (!raiz.classList.contains(PAINEL)) return;
      raiz.classList.remove(PAINEL);
      marcar('data-tuff-app-painel', false);
      cobrir();
      if (devolverFoco && forma !== 'ampla') {
        focar(origemDoPainel?.isConnected && visivel(origemDoPainel)
          ? origemDoPainel : gatilhos('data-tuff-app-painel').find(visivel));
      }
      origemDoPainel = null;
    }

    function abrirMais(botao, teclado) {
      // Os que a forma escondeu, e não os que o app escondeu com `hidden` por não caberem agora,
      // no próprio botão ou num grupo em volta dele.
      const escondidos = barra ? [...barra.querySelectorAll('[data-prioridade="baixa"]')].filter((b) => !b.closest('[hidden]') && !visivel(b)) : [];
      const itens = escondidos.map((b) => ({
        label: b.getAttribute('aria-label') || b.title || b.textContent.trim(),
        icon: (b.querySelector('use')?.getAttribute('href') || '').replace(/^#ico-/, '') || undefined,
        disabled: b.disabled || b.getAttribute('aria-disabled') === 'true',
        checked: b.hasAttribute('aria-pressed') ? b.getAttribute('aria-pressed') === 'true' : undefined,
        action: () => b.click(),
      }));
      const extra = opcoes.mais?.() || [];
      if (itens.length && extra.length) itens.push({ separator: true });
      itens.push(...extra);
      if (!itens.length) return;
      const r = botao.getBoundingClientRect();
      botao.setAttribute('aria-expanded', 'true');
      menuDoAmbiente(itens, r.right, r.bottom + 2, {
        teclado,
        aoFechar: () => botao.setAttribute('aria-expanded', 'false'),
      });
    }

    ouvir(raiz, 'click', (e) => {
      const gatilho = e.target.closest?.(GATILHO);
      if (gatilho && gatilho.closest('.tuff-app') === raiz) {
        if (gatilho.hasAttribute('data-tuff-app-gaveta')) {
          if (raiz.classList.contains(GAVETA)) fecharGaveta(true); else abrirGaveta(gatilho);
        } else if (gatilho.hasAttribute('data-tuff-app-painel')) {
          if (raiz.classList.contains(PAINEL) && forma !== 'ampla') fecharPainel(true);
          else abrirPainel(gatilho, true);
        } else if (gatilho.hasAttribute('data-tuff-app-mais')) {
          abrirMais(gatilho, e.detail === 0);
        } else {
          fecharPainel(true);
        }
        return;
      }
      if (e.target === veu) { fecharGaveta(true); return; }
      if (escolheuNaGaveta) { escolheuNaGaveta = false; fecharGaveta(true); }
    });

    // Escolher um lugar na gaveta fecha a gaveta. Um botão que abre alguma coisa dentro dela (um
    // ramo da árvore, um menu) não é escolha, e ela fica. A escolha é lida na captura, antes de o
    // app tratar o clique, e a gaveta fecha na borbulha, depois dele: um app que redesenha a
    // lateral no clique (o Chaveiro repinta os filtros com a contagem) tira o botão da árvore, e
    // na borbulha ele já não estaria dentro da lateral.
    let escolheuNaGaveta = false;
    ouvir(raiz, 'click', (e) => {
      const escolha = raiz.classList.contains(GAVETA) && lateral?.contains(e.target) && e.target.closest('button, a[href]');
      escolheuNaGaveta = !!escolha && !escolha.matches('[aria-expanded], [aria-haspopup]');
    }, true);

    // O Esc na moldura, e não no documento: no shell, o documento tem as outras janelas.
    ouvir(raiz, 'keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (raiz.classList.contains(GAVETA)) { e.preventDefault(); fecharGaveta(true); return; }
      if (raiz.classList.contains(PAINEL) && forma !== 'ampla') { e.preventDefault(); fecharPainel(true); }
    });

    function medir() {
      const largura = raiz.clientWidth;
      if (!largura) return;
      const nova = formaDe(largura);
      if (nova === forma) return;
      forma = nova;
      raiz.dataset.forma = nova;
      fecharGaveta(false);
      fecharPainel(nova !== 'ampla' && !!painel?.contains(document.activeElement));
      opcoes.aoMudarForma?.(nova);
    }
    const vigiaDaForma = typeof ResizeObserver === 'function' ? new ResizeObserver(medir) : null;
    vigiaDaForma?.observe(raiz);

    return {
      forma: () => forma,
      abrirGaveta: () => abrirGaveta(null),
      fecharGaveta: () => fecharGaveta(true),
      abrirPainel: (origem) => abrirPainel(origem || null),
      fecharPainel: () => fecharPainel(true),
      destruir() {
        vigiaDaForma?.disconnect();
        for (const f of desfazer) f();
        for (const el of inertes) el.inert = false;
        inertes.clear();
      },
    };
  }

  window.TuffApp = { ligar: ligarApp };
})();

// ─── A tabela ────────────────────────────────────────────────────────────────────────────────────
//
// A ordem é de quem desenha a tabela: ele sabe comparar as linhas. A peça diz qual coluna está
// ordenada e em que direção, no `aria-sort` de cada cabeçalho, e avisa do clique num deles. Uma
// coluna sem botão (`.tuff-tabela-ordem`) não se ordena, e fica sem `aria-sort`.

(function () {

  function marcar(cab, chave, crescente) {
    if (!cab) return;
    for (const th of cab.querySelectorAll('.tuff-tabela-th')) {
      const botao = th.querySelector('.tuff-tabela-ordem');
      if (!botao) { th.removeAttribute('aria-sort'); continue; }
      th.setAttribute('aria-sort', botao.dataset.chave !== chave ? 'none' : (crescente ? 'ascending' : 'descending'));
    }
  }

  function ligar(cab, aoOrdenar) {
    cab?.addEventListener('click', (e) => {
      const botao = e.target.closest('.tuff-tabela-ordem');
      if (botao && cab.contains(botao)) aoOrdenar(botao.dataset.chave);
    });
  }

  // ─── As larguras ───────────────────────────────────────────────────────────────────────────────
  //
  // Na forma em grade, o cabeçalho e as linhas leem o mesmo molde (`--tuff-tabela-colunas`), e a
  // peça o escreve na `raiz` a partir de `colunas`, uma entrada por coluna, na ordem do molde:
  //
  //     { largura: 20 }                          uma coluna fixa, sem alça (a do ícone)
  //     { chave: 'nome', resto: 160 }            a que fica com o espaço que sobra, com o mínimo dela
  //     { chave: 'tipo', largura: 130, min: 56 } uma coluna de largura própria, com alça
  //
  // Uma coluna de largura própria encolhe até o `min` quando a tabela aperta, e a do resto segura o
  // mínimo dela. A alça mora no cabeçalho da coluna (o filho de `cab` na mesma posição), na borda
  // de entrada, e arrastar a borda para a esquerda alarga a coluna, porque a coluna do resto fica
  // antes dela e é quem cede o espaço. As setas andam `PASSO` px (Shift, quatro vezes isso), Home e
  // End vão aos limites, e o duplo clique ajusta a coluna ao conteúdo: `medir(chave)` diz a largura
  // dele, e sem ela a peça mede as células desenhadas. `aoMudar({ chave: largura })` chega no fim
  // de cada gesto, e guardar as larguras é de quem chama.
  //
  // Na forma `<table>`, `raiz` é a tabela e `cab` a linha do cabeçalho. A peça põe a tabela em
  // `table-layout: fixed` (`.tuff-tabela--larguras`), a largura no `th` de cada coluna de largura
  // própria, e `auto` no da coluna do resto, que fica com o que sobra: no layout automático, uma
  // coluna de `width: 100%` espremeria as outras até o texto delas. As linhas podem morar num
  // `tbody` ou noutro elemento dentro de `raiz`; a peça as procura em `raiz` toda.

  const PASSO = 16;

  function colunas(raiz, cab, { colunas: lista = [], aoMudar = null, medir = null } = {}) {
    if (!raiz || !cab) return null;
    const emTabela = raiz.tagName === 'TABLE';
    const cols = lista.map((c) => ({ ...c }));
    const resto = cols.findIndex((c) => c.resto != null);
    const ajustavel = (c) => c.chave && c.largura != null && c.resto == null;
    const minDe = (c) => Math.max(0, c.min ?? 48);

    function molde() {
      return cols.map((c) => {
        if (c.resto != null) return `minmax(${c.resto}px, 1fr)`;
        return ajustavel(c) ? `minmax(${minDe(c)}px, ${c.largura}px)` : `${c.largura}px`;
      }).join(' ');
    }
    function aplicar() {
      if (!emTabela) { raiz.style.setProperty('--tuff-tabela-colunas', molde()); return; }
      raiz.classList.add('tuff-tabela--larguras');
      cols.forEach((c, i) => {
        const th = cab.children[i];
        if (!th) return;
        if (ajustavel(c) || (c.largura != null && c.resto == null)) th.style.width = `${c.largura}px`;
        else if (c.resto != null) th.style.width = 'auto';
      });
    }
    const larguras = () => Object.fromEntries(cols.filter(ajustavel).map((c) => [c.chave, c.largura]));
    const avisar = () => { try { aoMudar?.(larguras()); } catch (e) { console.warn('[TuffTabela] aoMudar:', e); } };

    // O que a coluna pode ganhar é o que a do resto tem acima do mínimo dela.
    function limite(i) {
      const atual = cab.children[i]?.offsetWidth || cols[i].largura;
      const folga = resto >= 0 ? Math.max(0, (cab.children[resto]?.offsetWidth || 0) - cols[resto].resto) : Infinity;
      return Math.max(minDe(cols[i]), Math.round(atual + folga));
    }

    // A largura do texto de uma célula com o recuo dela. Numa grade, o `scrollWidth` da célula
    // cortada já é o texto inteiro; numa tabela a célula tem a largura da coluna, e quem diz o texto
    // são os retângulos dos nós de texto, sem o que estiver posto por cima (a barra de um número).
    function conteudo(cel) {
      if (!cel) return 0;
      if (!emTabela) return cel.scrollWidth;
      let esq = Infinity;
      let dir = -Infinity;
      const nos = document.createTreeWalker(cel, window.NodeFilter.SHOW_TEXT);
      const r = document.createRange();
      for (let n = nos.nextNode(); n; n = nos.nextNode()) {
        if (!n.textContent.trim()) continue;
        r.selectNodeContents(n);
        const ret = r.getBoundingClientRect();
        esq = Math.min(esq, ret.left);
        dir = Math.max(dir, ret.right);
      }
      if (dir < esq) return 0;
      const cs = getComputedStyle(cel);
      return dir - esq + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    }

    function medirCelulas(i) {
      const th = cab.children[i];
      // O rótulo, com a seta da ordem ao lado dele.
      let maior = emTabela ? conteudo(th) + (th?.querySelector('.tuff-tabela-ordem') ? 12 : 0)
        : th?.querySelector('.tuff-tabela-ordem')?.scrollWidth || 0;
      for (const linha of raiz.querySelectorAll('.tuff-tabela-linha')) {
        if (linha.parentElement === cab) continue;
        maior = Math.max(maior, conteudo(linha.children[i]));
      }
      return Math.ceil(maior) + 2;
    }

    const alcas = [];
    cols.forEach((c, i) => {
      const th = cab.children[i];
      if (!ajustavel(c) || !th) return;
      const alca = document.createElement('div');
      alca.className = 'tuff-tabela-alca';
      alca.tabIndex = 0;
      alca.setAttribute('role', 'separator');
      alca.setAttribute('aria-orientation', 'vertical');
      const colNome = c.rotulo || th.textContent.trim();
      alca.setAttribute('aria-label', typeof VsshI18n !== 'undefined'
        ? VsshI18n.t('tuff.largura_coluna', 'Largura da coluna {coluna}', { coluna: colNome })
        : `Largura da coluna ${colNome}`);
      // A alça mora dentro do cabeçalho, e o nome dele sairia com a largura junto ("64 CPU").
      if (!th.hasAttribute('aria-label') && colNome) th.setAttribute('aria-label', colNome);
      th.prepend(alca);

      const largura = (l) => {
        const v = Math.min(limite(i), Math.max(minDe(c), Math.round(l)));
        c.largura = v;
        aplicar();
        alca.setAttribute('aria-valuemin', String(minDe(c)));
        alca.setAttribute('aria-valuemax', String(limite(i)));
        alca.setAttribute('aria-valuenow', String(v));
        return v;
      };
      const atual = () => th.offsetWidth || c.largura;
      alca.setAttribute('aria-valuenow', String(c.largura));

      let gesto = null;
      const ouvintes = {
        pointerdown(e) {
          if (e.button !== 0) return;
          e.preventDefault();
          gesto = { x: e.clientX, base: atual(), id: e.pointerId };
          alca.setPointerCapture?.(e.pointerId);
          alca.dataset.arrastando = '';
          document.documentElement.classList.add('tuff-alca-arrastando');
        },
        pointermove(e) {
          if (!gesto || e.pointerId !== gesto.id) return;
          largura(gesto.base - (e.clientX - gesto.x));
        },
        pointerup(e) {
          if (!gesto || e.pointerId !== gesto.id) return;
          gesto = null;
          delete alca.dataset.arrastando;
          document.documentElement.classList.remove('tuff-alca-arrastando');
          avisar();
        },
        keydown(e) {
          const passo = e.shiftKey ? PASSO * 4 : PASSO;
          let v = null;
          // A seta leva a borda para o lado dela: para a esquerda, a coluna alarga.
          if (e.key === 'ArrowLeft') v = atual() + passo;
          else if (e.key === 'ArrowRight') v = atual() - passo;
          else if (e.key === 'Home') v = minDe(c);
          else if (e.key === 'End') v = limite(i);
          if (v === null) return;
          e.preventDefault();
          largura(v);
          avisar();
        },
        dblclick(e) {
          e.preventDefault();
          e.stopPropagation();
          const medida = medir ? medir(c.chave) : null;
          largura(Number.isFinite(medida) && medida > 0 ? medida : medirCelulas(i));
          avisar();
        },
        // Um clique na alça não é um clique no cabeçalho: nem ordena, nem chega a quem está atrás.
        click(e) { e.stopPropagation(); },
        focus() { largura(atual()); },
      };
      ouvintes.pointercancel = ouvintes.pointerup;
      for (const [evento, fn] of Object.entries(ouvintes)) alca.addEventListener(evento, fn);
      alcas.push({ alca, ouvintes, emGesto: () => !!gesto });
    });

    aplicar();
    return {
      larguras,
      destruir() {
        for (const { alca, ouvintes, emGesto } of alcas) {
          for (const [evento, fn] of Object.entries(ouvintes)) alca.removeEventListener(evento, fn);
          if (emGesto()) document.documentElement.classList.remove('tuff-alca-arrastando');
          alca.remove();
        }
        alcas.length = 0;
      },
    };
  }

  window.TuffTabela = { marcar, ligar, colunas };
})();

// ─── A alça de largura ───────────────────────────────────────────────────────────────────────────
//
// A borda entre duas regiões lado a lado, que a pessoa arrasta para mudar a largura de uma delas.
// A `.tuff-alca` fica entre as duas, e `ligar` diz qual ela redimensiona: com `lado: 'fim'` a
// região vem depois dela (um painel à direita), e arrastar para a esquerda a alarga; com
// `lado: 'inicio'` ela vem antes (uma lateral). As setas andam `PASSO` px, Home e End vão aos
// limites, e o duplo clique volta à largura `padrao`. O `max` pode ser uma função, perguntada a
// cada gesto, para o limite acompanhar o tamanho do contêiner. A largura `inicial` só passa pelo
// `min`, porque na hora de ligar o contêiner pode ainda não ter tamanho; o `max` vale a partir
// do primeiro gesto.
//
// A largura é a que a região ocupa na tela, com padding e borda. A peça a escreve no estilo da
// região, descontando o padding e a borda de quem mede pelo conteúdo, e no `aria-valuenow` da
// alça, e avisa `aoMudar(largura)` no fim do gesto. Guardar a largura é de quem chama.

(function () {
  const PASSO = 16;

  function ligar(alca, { alvo, lado = 'fim', min = 160, max = 640, padrao = null, inicial = null, aoMudar = null } = {}) {
    if (!alca || !alvo) return null;
    const limite = () => Math.max(min, Math.round(typeof max === 'function' ? max() : max));
    const prender = (l) => Math.min(limite(), Math.max(min, Math.round(l)));
    const sentido = lado === 'fim' ? -1 : 1;

    alca.setAttribute('role', 'separator');
    alca.setAttribute('aria-orientation', 'vertical');
    if (!alca.hasAttribute('tabindex')) alca.tabIndex = 0;

    // O que a tela soma à largura do estilo numa região `content-box`.
    function bordas() {
      const cs = getComputedStyle(alvo);
      if (cs.boxSizing === 'border-box') return 0;
      return ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
        .reduce((soma, k) => soma + (parseFloat(cs[k]) || 0), 0);
    }

    function largura(l) {
      const v = prender(l);
      alvo.style.width = `${v - bordas()}px`;
      alca.setAttribute('aria-valuemin', String(min));
      alca.setAttribute('aria-valuemax', String(limite()));
      alca.setAttribute('aria-valuenow', String(v));
      return v;
    }

    const atual = () => alvo.getBoundingClientRect().width;

    alca.setAttribute('aria-valuemin', String(min));
    if (inicial != null) {
      const v = Math.max(min, Math.round(inicial));
      alvo.style.width = `${v - bordas()}px`;
      alca.setAttribute('aria-valuenow', String(v));
    } else {
      // Um separador que recebe foco precisa de valor desde já; a largura que a região tem agora,
      // ou o `min` quando ela ainda não tem tamanho, e o foco a acerta depois.
      alca.setAttribute('aria-valuenow', String(Math.max(min, Math.round(alvo.getBoundingClientRect().width))));
    }
    const avisar = (v) => { try { aoMudar?.(v); } catch (e) { console.warn('[TuffAlca] aoMudar:', e); } };

    let gesto = null;
    function aoApertar(e) {
      if (e.button !== 0) return;
      e.preventDefault();
      gesto = { x: e.clientX, base: atual(), id: e.pointerId };
      alca.setPointerCapture?.(e.pointerId);
      alca.dataset.arrastando = '';
      document.documentElement.classList.add('tuff-alca-arrastando');
    }
    function aoMover(e) {
      if (!gesto || e.pointerId !== gesto.id) return;
      largura(gesto.base + sentido * (e.clientX - gesto.x));
    }
    function aoSoltar(e) {
      if (!gesto || e.pointerId !== gesto.id) return;
      gesto = null;
      delete alca.dataset.arrastando;
      document.documentElement.classList.remove('tuff-alca-arrastando');
      avisar(largura(atual()));
    }
    function aoTeclar(e) {
      const passo = e.shiftKey ? PASSO * 4 : PASSO;
      let v = null;
      // A seta leva a borda para o lado dela, como o ponteiro levaria.
      if (e.key === 'ArrowLeft') v = atual() - sentido * passo;
      else if (e.key === 'ArrowRight') v = atual() + sentido * passo;
      else if (e.key === 'Home') v = min;
      else if (e.key === 'End') v = limite();
      if (v === null) return;
      e.preventDefault();
      avisar(largura(v));
    }
    function aoDuploClique() {
      if (padrao != null) avisar(largura(padrao));
    }
    // O foco do teclado lê a largura e o limite de agora, para o leitor de tela dizer os dois.
    function aoFocar() {
      if (atual() > 0) largura(atual());
    }

    alca.addEventListener('pointerdown', aoApertar);
    alca.addEventListener('pointermove', aoMover);
    alca.addEventListener('pointerup', aoSoltar);
    alca.addEventListener('pointercancel', aoSoltar);
    alca.addEventListener('keydown', aoTeclar);
    alca.addEventListener('dblclick', aoDuploClique);
    alca.addEventListener('focus', aoFocar);

    return {
      largura,
      destruir() {
        alca.removeEventListener('pointerdown', aoApertar);
        alca.removeEventListener('pointermove', aoMover);
        alca.removeEventListener('pointerup', aoSoltar);
        alca.removeEventListener('pointercancel', aoSoltar);
        alca.removeEventListener('keydown', aoTeclar);
        alca.removeEventListener('dblclick', aoDuploClique);
        alca.removeEventListener('focus', aoFocar);
        if (gesto) document.documentElement.classList.remove('tuff-alca-arrastando');
      },
    };
  }

  window.TuffAlca = { ligar };
})();

// ─── A lista longa ───────────────────────────────────────────────────────────────────────────────
//
// Uma lista de linhas de altura fixa que mantém no DOM só as linhas à vista, mais uma margem, e
// reaproveita os nós quando a pessoa rola. A altura inteira é um espaçador (`.tuff-lista-espaco`),
// e cada linha desenhada fica no lugar dela por `translateY`. Num aparelho fraco, criar dez mil
// elementos custa segundos e cada rolagem refaria o layout de todos; aqui o custo de rolar é o da
// tela.
//
//     const lista = TuffLista.ligar(recipiente, {
//       desenhar(el, item, i) { el.textContent = item.nome; },   escreve uma linha
//       criar() { … },              o nó de uma linha; sem ele, um `.tuff-item` com papel `listitem`
//       altura: 26,                 a altura da linha; sem ela, `--tuff-lista-linha` do recipiente
//       margem: 8,                  linhas desenhadas além das que aparecem, em cima e embaixo
//     });
//     lista.definir(itens, { manter })  troca os itens; `manter: false` volta ao topo
//     lista.mostrar(i)                  rola até a linha `i` aparecer, sem mexer se ela já aparece
//     lista.elementoDe(i)               o nó da linha `i`, se ela está desenhada
//     lista.indiceDe(el)                a linha de um nó, ou -1
//     lista.redesenhar()                escreve de novo as linhas desenhadas
//     lista.destruir()
//
// O recipiente é quem rola: um `.tuff-lista`, que a peça marca com `.tuff-lista--virtual`. Cada
// linha leva `aria-setsize` e `aria-posinset`, porque o leitor de tela não vê as linhas que não
// estão no DOM e contaria só as desenhadas. A peça escuta a rolagem e o tamanho do recipiente, e
// nada mais: sem rolar e sem mudar de tamanho, ela não faz trabalho nenhum.

(function () {

  function ligar(recipiente, { desenhar, criar = null, altura = null, margem = 8 } = {}) {
    if (!recipiente) return null;
    recipiente.classList.add('tuff-lista', 'tuff-lista--virtual');
    const espaco = document.createElement('div');
    espaco.className = 'tuff-lista-espaco';
    recipiente.append(espaco);
    const novo = criar || (() => {
      const el = document.createElement('div');
      el.className = 'tuff-item';
      el.setAttribute('role', 'listitem');
      return el;
    });
    const alturaDaLinha = () => altura || parseFloat(getComputedStyle(recipiente).getPropertyValue('--tuff-lista-linha')) || 26;
    let h = alturaDaLinha();
    let itens = [];
    const vivas = new Map();
    const livres = [];
    let inicio = -1;
    let fim = -1;
    let agendado = false;

    function pintar(forcar) {
      const topo = recipiente.scrollTop;
      const visivel = recipiente.clientHeight || 600;
      const de = Math.max(0, Math.floor(topo / h) - margem);
      const ate = Math.min(itens.length, Math.ceil((topo + visivel) / h) + margem);
      if (!forcar && de === inicio && ate === fim) return;
      for (const [i, el] of vivas) {
        if (forcar || i < de || i >= ate) {
          vivas.delete(i);
          livres.push(el);
        }
      }
      for (let i = de; i < ate; i++) {
        if (vivas.has(i)) continue;
        const el = livres.pop() || novo();
        el.style.transform = `translateY(${i * h}px)`;
        el.dataset.indice = String(i);
        el.setAttribute('aria-setsize', String(itens.length));
        el.setAttribute('aria-posinset', String(i + 1));
        desenhar(el, itens[i], i);
        if (!el.parentNode) espaco.append(el);
        el.hidden = false;
        vivas.set(i, el);
      }
      for (const el of livres) el.hidden = true;
      inicio = de;
      fim = ate;
    }

    function agendar() {
      if (agendado) return;
      agendado = true;
      requestAnimationFrame(() => {
        agendado = false;
        pintar(false);
      });
    }

    recipiente.addEventListener('scroll', agendar, { passive: true });
    const vigia = new ResizeObserver(agendar);
    vigia.observe(recipiente);

    return {
      get itens() { return itens; },
      get altura() { return h; },
      definir(novos, { manter = true } = {}) {
        itens = novos;
        h = alturaDaLinha();
        espaco.style.height = `${itens.length * h}px`;
        if (!manter) recipiente.scrollTop = 0;
        pintar(true);
      },
      redesenhar() { pintar(true); },
      mostrar(i) {
        const topo = i * h;
        if (topo < recipiente.scrollTop) recipiente.scrollTop = topo;
        else if (topo + h > recipiente.scrollTop + recipiente.clientHeight) recipiente.scrollTop = topo + h - recipiente.clientHeight;
        pintar(false);
      },
      elementoDe(i) { return vivas.get(i) || null; },
      indiceDe(el) {
        const linha = el?.closest?.('[data-indice]');
        return linha && espaco.contains(linha) ? Number(linha.dataset.indice) : -1;
      },
      destruir() {
        recipiente.removeEventListener('scroll', agendar);
        vigia.disconnect();
        espaco.remove();
        recipiente.classList.remove('tuff-lista--virtual');
      },
    };
  }

  window.TuffLista = { ligar };
})();

// ─── A árvore ────────────────────────────────────────────────────────────────────────────────────
//
// Pastas e itens sobre a lista longa. A árvore inteira vira um vetor das linhas que aparecem (as
// raízes, e o que há dentro das pastas abertas), e a lista desenha só as que cabem: abrir uma pasta
// com três mil itens é refazer o vetor, e não criar três mil elementos.
//
//     const arvore = TuffArvore.ligar(recipiente, {
//       rotulo: 'Notas do cofre',     o nome da árvore para o leitor de tela
//       abertas: ['Projetos'],        os ids das pastas que começam abertas
//       icone(no, aberta) { … },      o `#ico-…` de um nó; sem ele, pasta, pasta aberta e arquivo
//       desenhar(el, linha) { … },    o que a linha leva além do recuo, da seta, do ícone e do nome
//       aoAtivar(no, { novaAba }),    Enter ou clique num item; numa pasta, a peça abre e fecha
//       aoMenu(no, x, y),             o menu de contexto, pelo clique direito, pela tecla de menu ou
//                                     por Shift+F10; `no` é `null` no vazio da árvore
//       aoArrastar(evento, no),       quando existe, as linhas ficam arrastáveis
//       aoAlternar(abertas),          o conjunto de pastas abertas mudou (para guardar)
//     });
//     arvore.definir(raizes)          troca os nós
//     arvore.revelar(id, { rolar })   marca o nó como o aberto, abrindo as pastas acima dele
//     arvore.alternar(id, abrir)      abre ou fecha uma pasta
//     arvore.recolherTudo()
//     arvore.linhas                   o vetor das linhas que aparecem, `{ no, nivel, aberta }`
//     arvore.destruir()
//
// Um nó é `{ id, nome, filhos?, titulo? }`, e ter `filhos` (mesmo vazio) faz dele uma pasta. As
// linhas são `treeitem` com `aria-level`, `aria-expanded` nas pastas e `aria-setsize` e
// `aria-posinset` contados entre os irmãos. O foco do teclado é um só ponto de parada, na árvore,
// e a linha dele é a `aria-activedescendant`: as setas andam e abrem, Home e End vão às pontas, e
// uma letra salta para a próxima linha que começa com ela.

(function () {

  let serie = 0;
  const dobrar = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  function ligar(recipiente, opcoes = {}) {
    if (!recipiente) return null;
    const { rotulo = '', icone = null, desenhar = null, aoAtivar = () => {}, aoMenu = null, aoArrastar = null, aoAlternar = null } = opcoes;
    const base = `tuff-arvore-${++serie}`;
    const abertas = new Set(opcoes.abertas || []);
    const paiDe = new Map();
    const noDe = new Map();
    let raizes = [];
    let linhas = [];
    let foco = 0;
    let selecionado = null;
    let digitado = '';
    let relogio = 0;

    recipiente.classList.add('tuff-arvore');
    recipiente.setAttribute('role', 'tree');
    if (rotulo) recipiente.setAttribute('aria-label', rotulo);
    recipiente.tabIndex = 0;

    const iconeDe = (no, aberta) => (icone ? icone(no, aberta) : no.filhos ? (aberta ? '#ico-folder-open' : '#ico-folder') : '#ico-file');
    const lista = TuffLista.ligar(recipiente, {
      criar() {
        const el = document.createElement('div');
        el.className = 'tuff-item tuff-arvore-linha';
        el.setAttribute('role', 'treeitem');
        el.innerHTML = '<span class="tuff-arvore-recuo"></span>'
          + '<svg class="tuff-ico tuff-ico--sm tuff-arvore-seta" aria-hidden="true" focusable="false"><use href="#ico-chevron-down"></use></svg>'
          + '<svg class="tuff-ico tuff-ico--sm" aria-hidden="true" focusable="false"><use href=""></use></svg>'
          + '<span class="tuff-arvore-nome"></span>';
        if (aoArrastar) el.draggable = true;
        return el;
      },
      desenhar(el, linha, i) {
        const { no, nivel, aberta } = linha;
        el.id = `${base}-${i}`;
        el.style.setProperty('--tuff-arvore-nivel', String(nivel));
        el.children[2].firstChild.setAttribute('href', iconeDe(no, aberta));
        el.children[3].textContent = no.nome;
        el.title = no.titulo || '';
        if (no.filhos) el.setAttribute('aria-expanded', String(aberta));
        else el.removeAttribute('aria-expanded');
        el.setAttribute('aria-level', String(nivel + 1));
        el.setAttribute('aria-setsize', String(linha.irmaos));
        el.setAttribute('aria-posinset', String(linha.posicao));
        el.setAttribute('aria-selected', String(no.id === selecionado));
        el.classList.toggle('tuff-item--foco', i === foco);
        desenhar?.(el, linha);
      },
    });

    function achatar() {
      const antes = linhas[foco]?.no;
      const saida = [];
      const andar = (nos, nivel) => {
        nos.forEach((no, k) => {
          const aberta = !!no.filhos && abertas.has(no.id);
          saida.push({ no, nivel, aberta, irmaos: nos.length, posicao: k + 1 });
          if (aberta) andar(no.filhos, nivel + 1);
        });
      };
      andar(raizes, 0);
      linhas = saida;
      // o foco fica no mesmo nó quando ele continua à vista
      const j = antes ? linhas.findIndex((l) => l.no === antes) : -1;
      foco = j >= 0 ? j : Math.min(foco, Math.max(0, linhas.length - 1));
      lista.definir(linhas);
      marcarFoco();
    }

    function marcarFoco() {
      if (linhas.length) recipiente.setAttribute('aria-activedescendant', `${base}-${foco}`);
      else recipiente.removeAttribute('aria-activedescendant');
    }

    function moverFoco(i) {
      foco = Math.max(0, Math.min(linhas.length - 1, i));
      lista.mostrar(foco);
      lista.redesenhar();
      marcarFoco();
    }

    function alternar(id, abrir) {
      const aberta = abertas.has(id);
      if (abrir === undefined ? aberta : !abrir) abertas.delete(id); else abertas.add(id);
      if (aberta === abertas.has(id)) return;
      aoAlternar?.(new Set(abertas));
      achatar();
    }

    function ativar(linha, novaAba) {
      if (!linha) return;
      if (linha.no.filhos) alternar(linha.no.id);
      else aoAtivar(linha.no, { novaAba });
    }

    // A busca por digitação: as letras de quem digita em menos de 700 ms formam o começo de um
    // nome, e a mesma letra de novo anda entre os nomes que começam com ela.
    function saltar(letra) {
      clearTimeout(relogio);
      relogio = setTimeout(() => { digitado = ''; }, 700);
      const anterior = digitado;
      const repetida = anterior.length === 1 && dobrar(letra) === anterior;
      digitado = repetida ? anterior : anterior + dobrar(letra);
      const n = linhas.length;
      const de = repetida || !anterior ? foco + 1 : foco;
      for (let k = 0; k < n; k++) {
        const j = (de + k) % n;
        if (dobrar(linhas[j].no.nome).startsWith(digitado)) return j;
      }
      return -1;
    }

    const aoClicar = (e) => {
      const i = lista.indiceDe(e.target);
      if (i < 0) return;
      foco = i;
      marcarFoco();
      ativar(linhas[i], e.ctrlKey || e.metaKey);
      lista.redesenhar();
    };
    const aoClicarNoMeio = (e) => {
      const i = lista.indiceDe(e.target);
      if (i >= 0 && e.button === 1 && !linhas[i].no.filhos) aoAtivar(linhas[i].no, { novaAba: true });
    };
    const aoMenuDeContexto = (e) => {
      if (!aoMenu) return;
      e.preventDefault();
      const i = lista.indiceDe(e.target);
      aoMenu(i >= 0 ? linhas[i].no : null, e.clientX, e.clientY);
    };
    const aoComecarArraste = (e) => {
      const i = lista.indiceDe(e.target);
      if (i >= 0) aoArrastar?.(e, linhas[i].no);
    };
    const aoTeclar = (e) => {
      const linha = linhas[foco];
      switch (e.key) {
        case 'ArrowDown': moverFoco(foco + 1); break;
        case 'ArrowUp': moverFoco(foco - 1); break;
        case 'Home': moverFoco(0); break;
        case 'End': moverFoco(linhas.length - 1); break;
        case 'ArrowRight':
          if (linha?.no.filhos && !linha.aberta) alternar(linha.no.id, true);
          else if (linha?.aberta) moverFoco(foco + 1);
          break;
        case 'ArrowLeft': {
          if (linha?.aberta) { alternar(linha.no.id, false); break; }
          const pai = linha ? paiDe.get(linha.no.id) : null;
          if (pai) moverFoco(linhas.findIndex((l) => l.no === pai));
          break;
        }
        case 'Enter': ativar(linha, e.ctrlKey || e.metaKey); break;
        case 'ContextMenu':
        case 'F10': {
          if (e.key === 'F10' && !e.shiftKey) return;
          if (!aoMenu || !linha) return;
          const r = lista.elementoDe(foco)?.getBoundingClientRect();
          aoMenu(linha.no, r ? r.left + 24 : 0, r ? r.bottom : 0);
          break;
        }
        default: {
          if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
          const j = saltar(e.key);
          if (j < 0) return;
          moverFoco(j);
        }
      }
      e.preventDefault();
    };
    recipiente.addEventListener('click', aoClicar);
    recipiente.addEventListener('auxclick', aoClicarNoMeio);
    recipiente.addEventListener('contextmenu', aoMenuDeContexto);
    recipiente.addEventListener('dragstart', aoComecarArraste);
    recipiente.addEventListener('keydown', aoTeclar);

    return {
      get linhas() { return linhas; },
      lista,
      definir(nos) {
        raizes = nos;
        paiDe.clear();
        noDe.clear();
        const indexar = (filhos, pai) => {
          for (const no of filhos) {
            noDe.set(no.id, no);
            if (pai) paiDe.set(no.id, pai);
            if (no.filhos) indexar(no.filhos, no);
          }
        };
        indexar(raizes, null);
        achatar();
      },
      revelar(id, { rolar = true } = {}) {
        selecionado = id;
        let mudou = false;
        for (let p = paiDe.get(id); p; p = paiDe.get(p.id)) {
          if (!abertas.has(p.id)) { abertas.add(p.id); mudou = true; }
        }
        if (mudou) { aoAlternar?.(new Set(abertas)); achatar(); }
        const i = id == null ? -1 : linhas.findIndex((l) => l.no.id === id);
        if (i >= 0) {
          foco = i;
          marcarFoco();
          if (rolar) lista.mostrar(i);
        }
        lista.redesenhar();
      },
      alternar,
      recolherTudo() {
        if (!abertas.size) return;
        abertas.clear();
        aoAlternar?.(new Set(abertas));
        achatar();
      },
      destruir() {
        recipiente.removeEventListener('click', aoClicar);
        recipiente.removeEventListener('auxclick', aoClicarNoMeio);
        recipiente.removeEventListener('contextmenu', aoMenuDeContexto);
        recipiente.removeEventListener('dragstart', aoComecarArraste);
        recipiente.removeEventListener('keydown', aoTeclar);
        clearTimeout(relogio);
        lista.destruir();
        recipiente.classList.remove('tuff-arvore');
      },
    };
  }

  window.TuffArvore = { ligar };
})();

// ─── O tooltip ───────────────────────────────────────────────────────────────────────────────────
//
//     <button data-tuff-dica="Atualizar" data-tuff-dica-atalho="F5" aria-label="Atualizar">
//     <button data-tuff-dica="Colar" data-tuff-dica-mais="Nenhum arquivo copiado" aria-label="Colar">
//
//     TuffDica.ligar(el, texto, { lado, borda })     a descrição de um elemento: a dica, e o mesmo
//                                                    texto em `aria-description`
//     TuffDica.mostrar(el, texto, { lado, borda })   mostra já; `esconder()` tira
//     TuffDica.titulos({ zoom })                     o documento inteiro troca o `title` por ela
//
// Uma caixa só por documento, num `popover`: ela passa por cima de lista que rola, de diálogo e de
// vídeo em tela cheia, onde um `::after` seria cortado pela borda de quem o pediu. Os ouvintes moram
// no documento, então a dica de um botão que nasce depois vale sem ligar nada.
//
// Ela aparece com o ponteiro parado por meio segundo, e na hora quando a anterior acabou de sair,
// para a pessoa percorrer uma barra sem esperar em cada botão. O Tab e as setas também a mostram.
// Ela some com o clique, a rolagem, uma tecla e a saída do ponteiro. O dedo não a abre.
//
// O lugar é embaixo do elemento, e em cima quando não cabe. `data-tuff-dica-lado` (`acima`,
// `abaixo`, `esquerda`, `direita`), no elemento ou num ancestral, troca o preferido. `borda` é o
// elemento de cuja lateral a dica sai, para a de uma linha não cobrir a lista. Um atalho entre parênteses no fim do texto, "Voltar (Alt+←)", vai para a direita, apagado.
//
// Um texto igual ao que o elemento já mostra inteiro não abre dica: o nome de um arquivo só ganha
// uma quando a linha o cortou, e ela sai alinhada ao começo do nome.
//
// A dica é reforço para o olho. O nome acessível do elemento continua sendo dele (`aria-label`, ou
// o texto visível).
//
// ─── O `title` ────────────────────────────────────────────────────────────────
//
// `titulos()` é para quem já escreve `title` pela tela toda, como o shell. O navegador desenha o
// `title` de qualquer ancestral do ponteiro e não oferece como recusar, então o atributo sai do
// elemento enquanto o ponteiro está nele e volta quando sai. O elemento que só tem o `title` como
// nome ganha um `aria-label` nesse intervalo. Um `title` escrito com o ponteiro em cima (o botão
// que troca de rótulo no clique) é recolhido do mesmo jeito, e quem lê `el.title` nesse intervalo
// recebe o texto de sempre.

(function () {
  if (typeof document === 'undefined' || !document.addEventListener || !document.documentElement) return;

  const ESPERA_MS = 500;
  const QUENTE_MS = 400;
  const MARGEM = 8;
  const VAO = 6;
  const LARGO = 240;
  const ATALHO = /^(.+?) \(((?:(?:Ctrl|Alt|AltGr|Shift|Mayús|Meta|Cmd|Win|Super)\+)*(?:F\d{1,2}|Esc|Enter|Intro|Tab|Del|Delete|Supr|Home|End|Espaço|Espacio|Space|[A-Z0-9←→↑↓]))\)$/;
  const CAMINHO = /^(?:\/|~\/|[a-z][a-z0-9+.-]*:\/\/)\S/i;
  const LADOS = new Set(['acima', 'abaixo', 'esquerda', 'direita']);

  /** As dicas de `ligar`: do elemento ao texto e às opções. */
  const ligados = new WeakMap();
  /** Os `title` recolhidos: do elemento ao texto e se ele ganhou um `aria-label` no lugar. */
  const recolhidos = new Map();

  let caixa = null;
  let zoomDe = null;
  let comTitulos = false;
  let relogio = 0;
  let olhada = 0;
  let sumiu = -Infinity;
  let sob = null;       // o último elemento sob o ponteiro
  let atual = null;     // o dono da dica que o ponteiro ou o foco escolheu
  let ponteiroX = null;
  let porTecla = false;

  // ─── O texto ──────────────────────────────────────────────────────────────

  function dicaDe(el) {
    const l = ligados.get(el);
    if (l) return { texto: l.texto, op: l.op };
    if (el.dataset?.tuffDica) return { texto: el.dataset.tuffDica, atalho: el.dataset.tuffDicaAtalho, mais: el.dataset.tuffDicaMais };
    const texto = recolhidos.get(el)?.texto || (comTitulos && el.getAttribute('title')) || '';
    return texto ? { texto } : null;
  }

  function donoDe(no) {
    for (let el = no; el && el.nodeType === 1; el = el.parentElement) if (dicaDe(el)) return el;
    return null;
  }

  const limpo = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  /** O pedaço de `el` que o corte escondeu, ou `null` quando ele aparece inteiro. */
  function cortadoEm(el) {
    for (const n of [el, ...el.querySelectorAll('*')]) {
      if (window.TuffNome?.cortou(n)) return n;
      if (n.childElementCount && n !== el) continue;
      if (n.scrollWidth > n.clientWidth + 1 && n.clientWidth && getComputedStyle(n).overflowX !== 'visible') return n;
    }
    return null;
  }

  function desenhar(d) {
    const linhas = String(d.texto).split('\n').map((l) => l.trim()).filter(Boolean);
    let nome = linhas.shift() || '';
    let atalho = d.atalho || '';
    const m = !atalho && ATALHO.exec(nome);
    if (m) [, nome, atalho] = m;
    if (d.mais) linhas.push(d.mais);
    const parte = (classe, texto) => {
      const s = document.createElement('div');
      s.className = classe;
      s.textContent = texto;
      return s;
    };
    const cab = parte('tuff-dica-flutuante-linha', '');
    cab.append(parte('', nome));
    if (atalho) cab.append(parte('tuff-dica-flutuante-atalho', atalho));
    caixa.replaceChildren(cab, ...linhas.map((l) => parte(`tuff-dica-flutuante-mais${CAMINHO.test(l) ? ' tuff-dica-flutuante-caminho' : ''}`, l)));
  }

  // ─── A caixa ──────────────────────────────────────────────────────────────

  const aberta = () => !!caixa && !caixa.hidden;

  function abrir(el, d, { entra = false, x = null } = {}) {
    clearTimeout(relogio);
    if (!el.isConnected) { esconder(); return; }
    const corte = cortadoEm(el);
    if (!corte && !d.atalho && !d.mais && limpo(d.texto) === limpo(el.textContent)) { esconder(); return; }
    if (!caixa?.isConnected) {
      caixa = document.createElement('div');
      caixa.className = 'tuff-dica-flutuante';
      caixa.setAttribute('role', 'tooltip');
      caixa.setAttribute('popover', 'manual');
      document.body.append(caixa);
    } else if (caixa.hidePopover && caixa.matches(':popover-open')) caixa.hidePopover();
    desenhar(d);
    caixa.classList.toggle('tuff-dica-flutuante--entra', entra);
    caixa.hidden = false;
    caixa.showPopover?.();

    const z = zoomDe?.(el) || 1;
    caixa.style.zoom = z === 1 ? '' : String(z);
    const w = caixa.offsetWidth * z;
    const h = caixa.offsetHeight * z;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const r = el.getBoundingClientRect();
    const op = d.op || {};
    const pedido = op.lado || el.closest('[data-tuff-dica-lado]')?.dataset.tuffDicaLado;
    const lado = LADOS.has(pedido) ? pedido : 'abaixo';
    let left;
    let top;
    if (lado === 'direita' || lado === 'esquerda') {
      const b = (op.borda || el).getBoundingClientRect();
      const dir = b.right + VAO;
      const esq = b.left - VAO - w;
      if (lado === 'direita') left = dir + w > vw - MARGEM && esq >= MARGEM ? esq : dir;
      else left = esq < MARGEM ? dir : esq;
      top = r.top + r.height / 2 - h / 2;
    } else {
      // Num elemento largo, o meio dele fica longe do que a pessoa olha: o nome cortado, ou o ponteiro.
      if (r.width <= LARGO) left = r.left + r.width / 2 - w / 2;
      else if (corte && corte !== el) left = corte.getBoundingClientRect().left - 10 * z;
      else left = x == null ? r.left : x - w / 2;
      const abaixo = r.bottom + VAO;
      const acima = r.top - VAO - h;
      if (lado === 'acima') top = acima < MARGEM ? abaixo : acima;
      else top = abaixo + h > vh - MARGEM && acima >= MARGEM ? acima : abaixo;
    }
    caixa.style.left = `${Math.max(MARGEM, Math.min(left, vw - w - MARGEM)) / z}px`;
    caixa.style.top = `${Math.max(MARGEM, Math.min(top, vh - h - MARGEM)) / z}px`;
  }

  /** Tira a dica. `frio` faz a seguinte esperar de novo: o clique e a tecla encerram o passeio. */
  function esconder(frio) {
    clearTimeout(relogio);
    if (aberta()) {
      if (caixa.hidePopover && caixa.matches(':popover-open')) caixa.hidePopover();
      caixa.hidden = true;
      sumiu = performance.now();
    }
    if (frio) sumiu = -Infinity;
  }

  // ─── O `title` recolhido ──────────────────────────────────────────────────

  const vigia = new MutationObserver((mudancas) => {
    for (const { target: el } of mudancas) {
      if (!recolhidos.has(el) || !el.hasAttribute('title')) continue;
      recolher(el);
      if (el === atual && aberta()) {
        const d = dicaDe(el);
        if (d) abrir(el, d, { x: ponteiroX }); else esconder();
      }
    }
  });

  function recolher(el) {
    const texto = el.getAttribute('title');
    const antes = recolhidos.get(el);
    const semNome = antes ? antes.semNome
      : !el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby') && !limpo(el.textContent);
    if (semNome) el.setAttribute('aria-label', texto);
    recolhidos.set(el, { texto, semNome });
    el.removeAttribute('title');
    if (antes) return;
    vigia.observe(el, { attributes: true, attributeFilter: ['title'] });
    Object.defineProperty(el, 'title', {
      configurable: true,
      get: () => el.getAttribute('title') ?? recolhidos.get(el)?.texto ?? '',
      set: (v) => el.setAttribute('title', v),
    });
  }

  function devolver(el) {
    const { texto, semNome } = recolhidos.get(el);
    recolhidos.delete(el);
    delete el.title;
    if (semNome && el.getAttribute('aria-label') === texto) el.removeAttribute('aria-label');
    if (!el.hasAttribute('title')) el.setAttribute('title', texto);
  }

  function acertarTitulos(no) {
    if (!comTitulos) return;
    const cadeia = new Set();
    for (let el = no; el && el.nodeType === 1; el = el.parentElement) cadeia.add(el);
    let saiu = false;
    for (const el of [...recolhidos.keys()]) if (!cadeia.has(el)) { devolver(el); saiu = true; }
    // Um observador não larga um alvo só: ele recomeça com os que ficaram.
    if (saiu) {
      vigia.disconnect();
      for (const el of recolhidos.keys()) vigia.observe(el, { attributes: true, attributeFilter: ['title'] });
    }
    for (const el of cadeia) if (el.hasAttribute('title') && !el.matches('iframe, webview')) recolher(el);
  }

  // ─── O ponteiro, o foco e as saídas ───────────────────────────────────────

  function olhar() {
    olhada = 0;
    acertarTitulos(sob);
    const el = donoDe(sob);
    if (el === atual) return;
    const quente = aberta() || performance.now() - sumiu < QUENTE_MS;
    esconder();
    atual = el;
    if (!el) return;
    const ir = (entra) => { const d = el === atual && dicaDe(el); if (d) abrir(el, d, { entra, x: ponteiroX }); };
    if (quente) ir(false);
    else relogio = setTimeout(() => ir(true), ESPERA_MS);
  }

  // A volta seguinte do laço, e não o próprio evento: quem escreve o `title` no `mouseenter` (a
  // lista de Arquivos, que só então mede o corte) roda depois do `pointerover`.
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    sob = e.target;
    ponteiroX = e.clientX;
    if (!olhada) olhada = setTimeout(olhar, 0);
  }, true);
  document.addEventListener('pointermove', (e) => { ponteiroX = e.clientX; }, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', () => { sob = null; olhar(); });

  document.addEventListener('pointerdown', () => {
    porTecla = false;
    // O aperto que chega na mesma volta do `pointerover`: a olhada roda já, para a espera que ela
    // arma cair aqui embaixo, e a dica não abrir por cima do que o clique abriu.
    if (olhada) { clearTimeout(olhada); olhar(); }
    esconder(true);
  }, true);
  document.addEventListener('dragstart', () => esconder(true), true);
  document.addEventListener('scroll', () => { if (aberta()) esconder(true); }, { capture: true, passive: true });
  document.addEventListener('wheel', () => { if (aberta()) esconder(true); }, { capture: true, passive: true });
  window.addEventListener('blur', () => esconder(true));
  window.addEventListener('resize', () => esconder(true));
  document.addEventListener('keydown', (e) => {
    if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) return;
    porTecla = /^(Tab|Arrow\w+|Home|End)$/.test(e.key);
    esconder(true);
  }, true);
  document.addEventListener('focusin', (e) => {
    if (!porTecla) return;
    const d = e.target.nodeType === 1 && dicaDe(e.target);
    if (d) { atual = e.target; abrir(e.target, d); }
  });
  document.addEventListener('focusout', () => { if (porTecla) esconder(); });

  // A folha sozinha, sem este arquivo, desenha a dica num `::after`. O atributo a desliga.
  document.documentElement.setAttribute('data-dica-por-script', '');

  window.TuffDica = {
    ligar(el, texto, op) {
      if (!el) return;
      if (texto) { ligados.set(el, { texto: String(texto), op }); el.setAttribute('aria-description', texto); }
      else { ligados.delete(el); el.removeAttribute('aria-description'); }
    },
    mostrar(el, texto, op) { if (el && texto) abrir(el, { texto: String(texto), op }); else esconder(); },
    esconder: () => esconder(),
    titulos(op) { comTitulos = true; zoomDe = op?.zoom || null; },
  };
})();

// ─── O limpar da busca ───────────────────────────────────────────────────────────────────────────
//
// O botão `.tuff-busca-limpar` esvazia o `.tuff-busca` da mesma caixa e manda um `input`, como se a
// pessoa tivesse apagado o texto: quem filtra no `input` do campo já refaz a lista, sem escutar o
// botão. O foco volta ao campo, para a pessoa digitar a busca seguinte. Um ouvinte só, no
// documento, serve a toda busca da página, inclusive às que nascem depois. Fora de um documento
// (o arquivo avaliado sem DOM, para usar `TuffArquivo`), não há o que escutar.

if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('click', (e) => {
    const botao = e.target.closest?.('.tuff-busca-limpar');
    const campo = botao?.closest('.tuff-busca-caixa')?.querySelector('.tuff-busca');
    if (!campo) return;
    campo.value = '';
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.focus();
  });
}

// ─── O copiar do bloco de código ──────────────────────────────────────────────
//
// O botão `.tuff-codigo-copiar` copia o texto do `.tuff-codigo-corpo` do mesmo `.tuff-codigo`. A
// área de transferência recusa a cópia fora de um contexto seguro e sem a permissão dela, e os dois
// casos acontecem em uso comum; por isso a recusa também tem resposta. O bloco dispara `tuff-copiou`
// com `detail.ok`, para quem quer avisar de outro jeito. Um botão só de texto troca o rótulo pelo de
// `data-copiado` ou de `data-falhou` por um instante, com `aria-live`, e volta ao rótulo dele. Um
// ouvinte só, no documento, serve a todo bloco da página.

if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('click', (e) => {
    const botao = e.target.closest?.('.tuff-codigo-copiar');
    const bloco = botao?.closest('.tuff-codigo');
    const corpo = bloco?.querySelector('.tuff-codigo-corpo');
    if (!corpo) return;
    const responder = (ok) => {
      bloco.dispatchEvent(new CustomEvent('tuff-copiou', { bubbles: true, detail: { ok } }));
      const frase = ok ? botao.dataset.copiado : botao.dataset.falhou;
      if (!frase || botao.childElementCount || botao.dataset.tuffRotulo !== undefined) return;
      botao.dataset.tuffRotulo = botao.textContent;
      botao.setAttribute('aria-live', 'polite');
      botao.textContent = frase;
      setTimeout(() => {
        botao.textContent = botao.dataset.tuffRotulo;
        delete botao.dataset.tuffRotulo;
      }, ok ? 1500 : 2500);
    };
    const copia = navigator.clipboard?.writeText
      ? navigator.clipboard.writeText(corpo.textContent)
      : Promise.reject(new Error('sem área de transferência'));
    copia.then(() => responder(true), () => responder(false));
  });
}

// ─── O diálogo ──────────────────────────────────────────────────────────────
//
// Uma pergunta dentro do documento de quem a faz. O desenho é o do diálogo do ambiente: o título
// é a pergunta, o texto é a consequência, e cada botão diz o verbo.
//
//     const resposta = await TuffDialogo.abrir({
//       titulo: 'Descartar a edição?',
//       texto: 'O que você mudou desde 14:20 se perde.',
//       acoes: [{ id: 'manter', rotulo: 'Continuar editando' }, { id: 'descartar', rotulo: 'Descartar', perigo: true }],
//     });
//
// `abrir` resolve o `id` do botão escolhido, ou `null` quando a pessoa sai pelo Esc. Uma ação
// `principal` é a que o Enter escolhe, e uma ação `perigo` pinta o botão de destruir, põe o tom e
// abre o foco no botão que não destrói. `conteudo` é um nó de quem chama (um campo, uma lista de
// formatos), posto abaixo do texto; os valores dele são lidos por quem chama depois da resposta.
// `tom: 'erro'` põe o tom do que falhou.
//
// O diálogo é de quem desenha o próprio conteúdo, ou de quem roda fora do ambiente. O que o
// ambiente faz pelo app (o seletor de arquivo, a senha que vai ao cofre) se pede a ele, pela ponte.
(function () {
  let seq = 0;
  // Os diálogos abertos neste documento, na ordem em que abriram: só o último responde.
  const abertos = [];

  function el(tag, classe, texto) {
    const no = document.createElement(tag);
    if (classe) no.className = classe;
    if (texto != null) no.textContent = texto;
    return no;
  }

  const ICONE_DO_TOM = { erro: 'warning', perigo: 'trash' };

  /**
   * A marcação de um diálogo, sem a moldura: `{ raiz, botoes }`. `raiz` é o `.tuff-dialogo`, com o
   * papel e os rótulos de acessibilidade, e `botoes` é a lista dos botões na ordem das ações.
   */
  function montar({ titulo = '', texto = '', acoes = [], tom = null, icone = null, conteudo = null } = {}) {
    const id = `tuff-dialogo-${++seq}`;
    const destroi = acoes.some((a) => a && a.perigo);
    const oTom = tom === 'erro' ? 'erro' : (tom === 'perigo' || destroi ? 'perigo' : null);
    const raiz = el('div', 'tuff-dialogo');
    raiz.setAttribute('role', oTom ? 'alertdialog' : 'dialog');
    raiz.setAttribute('aria-modal', 'true');
    raiz.setAttribute('aria-labelledby', `${id}-t`);

    const corpo = el('div', 'tuff-dialogo-corpo');
    if (oTom) {
      const marca = el('span', `tuff-dialogo-tom tuff-dialogo-tom--${oTom}`);
      if (typeof TuffIcones !== 'undefined') marca.innerHTML = TuffIcones.svg(icone || ICONE_DO_TOM[oTom]);
      corpo.append(marca);
    }
    const area = el('div', 'tuff-dialogo-texto');
    const h = el('h2', 'tuff-dialogo-titulo', titulo);
    h.id = `${id}-t`;
    area.append(h);
    if (texto) {
      const p = el('p', 'tuff-dialogo-mensagem', texto);
      p.id = `${id}-x`;
      raiz.setAttribute('aria-describedby', p.id);
      area.append(p);
    }
    if (conteudo instanceof Node) area.append(conteudo);
    corpo.append(area);

    const fila = el('div', 'tuff-dialogo-acoes');
    const botoes = acoes.filter((a) => a && typeof a.id === 'string' && typeof a.rotulo === 'string').map((a) => {
      const b = el('button', 'tuff-btn', a.rotulo);
      b.type = 'button';
      if (a.perigo) b.classList.add('tuff-btn--perigo');
      else if (a.principal) b.classList.add('tuff-btn--primario');
      b.dataset.acao = a.id;
      return b;
    });
    fila.append(...botoes);
    raiz.append(corpo, fila);
    return { raiz, botoes };
  }

  /** O resto do documento fica fora do ponteiro, do teclado e do leitor de tela com um diálogo aberto. */
  function bloquear() {
    const daFrente = abertos.at(-1);
    for (const no of document.body.children) {
      if (no.classList.contains('tuff-dialogo-veu')) continue;
      if (no.classList.contains('tuff-dialogo')) { no.inert = no !== daFrente; continue; }
      if (abertos.length) {
        if (!no.inert) { no.inert = true; no.dataset.tuffDialogoInerte = ''; }
      } else if ('tuffDialogoInerte' in no.dataset) {
        no.inert = false;
        delete no.dataset.tuffDialogoInerte;
      }
    }
  }

  function abrir(opcoes = {}) {
    const acoes = Array.isArray(opcoes.acoes) ? opcoes.acoes : [];
    if (!acoes.some((a) => a && typeof a.id === 'string' && typeof a.rotulo === 'string')) {
      return Promise.reject(new Error('TuffDialogo.abrir pede ao menos uma ação, com id e rotulo'));
    }
    const { raiz, botoes } = montar(opcoes);
    const veu = el('div', 'tuff-dialogo-veu');
    const quemAbriu = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    const principal = acoes.find((a) => a && a.principal && !a.perigo);
    const destroi = acoes.some((a) => a && a.perigo);

    return new Promise((resolver) => {
      function responder(valor) {
        const i = abertos.indexOf(raiz);
        if (i < 0) return;
        abertos.splice(i, 1);
        const devolver = raiz.contains(document.activeElement) || document.activeElement === document.body;
        raiz.remove();
        veu.remove();
        bloquear();
        if (devolver && quemAbriu?.isConnected && !quemAbriu.closest('[inert]')) quemAbriu.focus({ preventScroll: true });
        resolver(valor);
      }

      for (const b of botoes) b.addEventListener('click', () => responder(b.dataset.acao));
      // O clique no véu deixa o teclado onde está, dentro do diálogo.
      veu.addEventListener('mousedown', (e) => e.preventDefault());
      raiz.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); responder(null); return; }
        if (e.key === 'Enter' && principal && !e.target.matches('textarea, button, a[href]')) {
          e.preventDefault();
          responder(principal.id);
          return;
        }
        if (e.key !== 'Tab') return;
        // O Tab dá a volta dentro do diálogo.
        const focaveis = [...raiz.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
          .filter((no) => !no.disabled && no.getClientRects().length);
        if (!focaveis.length) return;
        const primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1];
        if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
        else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
      });

      abertos.push(raiz);
      document.body.append(veu, raiz);
      bloquear();
      // O foco abre no campo de quem chama; sem campo, no botão que não destrói quando há um que
      // destrói, e no principal no resto.
      const campo = raiz.querySelector('.tuff-dialogo-texto input, .tuff-dialogo-texto select, .tuff-dialogo-texto textarea');
      const seguro = destroi ? botoes.find((b) => !b.classList.contains('tuff-btn--perigo')) : null;
      (campo || seguro || botoes.find((b) => b.classList.contains('tuff-btn--primario')) || botoes[0])?.focus();
      if (campo) campo.select?.();
    });
  }

  window.TuffDialogo = { abrir, montar };
})();

