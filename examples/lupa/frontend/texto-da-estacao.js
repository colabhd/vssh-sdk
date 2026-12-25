/* O texto das páginas escaneadas, lido na estação.
 *
 * O pdf.js monta a camada que se seleciona, e a busca, com o texto que o documento traz. Uma página
 * escaneada não traz nenhum. `TextoDaEstacao.ligar` completa o que falta: a página sem uma letra
 * ganha o que a estação leu da imagem dela (`api/texto`), no formato do pdf.js, e a seleção, a
 * cópia e a busca funcionam sem saber de onde o texto veio.
 *
 * A página que está na tela é lida quando aparece. As outras só são lidas durante uma busca, de
 * `buscando(true)` até `buscando(false)`, porque cada uma ocupa a estação por uns 2 s.
 */
(() => {
  'use strict';

  const FONTE = 'texto-da-estacao';
  const ESTILOS = { [FONTE]: { ascent: 0.8, descent: -0.2, vertical: false, fontFamily: 'sans-serif' } };
  // Quem rola depressa passa por páginas em que não para, e a leitura espera a página ficar.
  const ESPERA_MS = 300;

  const temLetra = (itens) => itens.some((i) => i.str && i.str.trim());

  /** As linhas da estação como os itens de texto do pdf.js, nas coordenadas da página. */
  function itensDa(page, linhas) {
    const vista = page.getViewport({ scale: 1 });
    const ponto = (x, y) => vista.convertToPdfPoint(x * vista.width, y * vista.height);
    const itens = [];
    for (const { y, h, palavras } of linhas) {
      const base = y + h * 0.8;
      const [ax, ay] = ponto(0, y);
      const [bx, by] = ponto(0, y + h);
      const corpo = Math.hypot(bx - ax, by - ay);
      palavras.forEach(([x, w, texto], i) => {
        const seguinte = palavras[i + 1];
        // O espaço vai junto da palavra, até o começo da seguinte.
        const fim = seguinte ? Math.max(x + w, seguinte[0]) : x + w;
        const [px, py] = ponto(x, base);
        const [qx, qy] = ponto(fim, base);
        const largura = Math.hypot(qx - px, qy - py) || 1;
        const cos = (qx - px) / largura;
        const sen = (qy - py) / largura;
        itens.push({
          str: seguinte ? `${texto} ` : texto, dir: 'ltr', width: largura, height: corpo,
          transform: [corpo * cos, corpo * sen, -corpo * sen, corpo * cos, px, py],
          fontName: FONTE, hasEOL: !seguinte,
        });
      });
    }
    return itens;
  }

  const esperar = (ms, sinal) => new Promise((ok) => {
    const relogio = setTimeout(ok, ms);
    sinal.addEventListener('abort', () => { clearTimeout(relogio); ok(); }, { once: true });
  });

  /**
   * Liga a estação ao texto de `doc`. `url(n)` é o endereço da leitura de uma página. A busca chama
   * `aoLer(n)` quando começa a ler a página `n`, e `aoLido()` quando a leitura termina.
   */
  function ligar(doc, { url, aoLer = () => {}, aoLido = () => {} }) {
    let ativa = true;
    let busca = null;               // o AbortController da busca em curso
    let interrompida = false;
    const lidas = new Map();        // de página para as linhas dela
    const naBusca = new Map();      // de página para a Promise da leitura pedida pela busca
    const prontas = new WeakSet();
    const pegar = doc.getPage.bind(doc);

    /** As linhas da página, ou `null` quando a estação não as leu. */
    async function ler(n, sinal) {
      if (lidas.has(n)) return lidas.get(n);
      if (!ativa || sinal.aborted) return null;
      try {
        const r = await fetch(url(n), { signal: sinal });
        if (r.status === 503) ativa = false;
        // Uma página que a estação não consegue ler não é pedida de novo.
        if (!r.ok) { if (r.status === 422) lidas.set(n, []); return null; }
        const { linhas } = await r.json();
        lidas.set(n, linhas);
        return linhas;
      } catch { return null; }      // a rede, ou quem pediu foi embora
    }

    function lerNaBusca(n) {
      if (!naBusca.has(n)) naBusca.set(n, ler(n, busca.signal));
      return naBusca.get(n);
    }

    doc.getPage = async (n) => {
      const page = await pegar(n);
      if (prontas.has(page)) return page;
      prontas.add(page);
      const daPagina = page.streamTextContent.bind(page);
      const inteiro = async (params) => {
        const tudo = { items: [], styles: {}, lang: null };
        const leitor = daPagina(params).getReader();
        for (;;) {
          const { done, value } = await leitor.read();
          if (done) return tudo;
          tudo.lang ??= value.lang;
          Object.assign(tudo.styles, value.styles);
          tudo.items.push(...value.items);
        }
      };

      // A camada de texto da página na tela. O que o documento traz passa direto.
      page.streamTextContent = (params) => {
        const desistencia = new AbortController();
        const leitor = daPagina(params).getReader();
        let achou = false;
        return new ReadableStream({
          async pull(saida) {
            const { done, value } = await leitor.read();
            if (!done) {
              achou = achou || temLetra(value.items);
              saida.enqueue(value);
              return;
            }
            if (!achou && ativa) {
              if (!lidas.has(n)) await esperar(ESPERA_MS, desistencia.signal);
              const linhas = await ler(n, desistencia.signal);
              if (desistencia.signal.aborted) return;
              if (linhas) saida.enqueue({ items: itensDa(page, linhas), styles: ESTILOS, lang: null });
            }
            saida.close();
          },
          cancel(motivo) {
            desistencia.abort();
            return leitor.cancel(motivo);
          },
        });
      };

      // O texto que a busca e o "copiar tudo" percorrem, página por página.
      page.getTextContent = async (params) => {
        const texto = await inteiro(params);
        if (temLetra(texto.items) || !ativa) return texto;
        let linhas = lidas.get(n);
        if (!linhas && busca) {
          const { signal } = busca;
          aoLer(n);
          const leitura = lerNaBusca(n);
          // A seguinte vai junto: a estação lê duas por vez.
          if (n < doc.numPages) antecipar(n + 1, signal);
          linhas = await leitura;
          aoLido();
          if (!linhas && ativa) interrompida = true;
        } else if (!linhas) interrompida = true;
        return linhas ? { items: itensDa(page, linhas), styles: ESTILOS, lang: null } : texto;
      };
      page.semTexto = async () => !temLetra((await inteiro({})).items);
      return page;
    };

    async function antecipar(n, sinal) {
      if (lidas.has(n) || naBusca.has(n)) return;
      try {
        const page = await doc.getPage(n);
        if (await page.semTexto() && busca && busca.signal === sinal) lerNaBusca(n);
      } catch { /* a busca chega nela e trata */ }
    }

    return {
      /** Liga e desliga a leitura das páginas que a busca percorre. */
      buscando(sim) {
        if (sim === !!busca) return;
        if (sim) busca = new AbortController();
        else { busca.abort(); busca = null; }
        naBusca.clear();
      },
      /** A última busca passou por alguma página sem o texto dela? A seguinte percorre de novo. */
      ficouPelaMetade() {
        const sim = interrompida;
        interrompida = false;
        return sim;
      },
    };
  }

  /** O texto corrido de uma leitura, com uma linha em branco entre os parágrafos. */
  function corrido(linhas) {
    let anterior = null;
    return linhas.map(({ p, palavras }) => {
      const quebra = anterior !== null && p !== anterior ? '\n' : '';
      anterior = p;
      return quebra + palavras.map((w) => w[2]).join(' ');
    }).join('\n');
  }

  window.TextoDaEstacao = { ligar, corrido };
})();
