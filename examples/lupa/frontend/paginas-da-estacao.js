/* As páginas de um PDF pesado, desenhadas na estação.
 *
 * O pdf.js abre o documento, põe a camada de texto e os links e faz a busca. Num documento
 * escaneado, desenhar cada página custa a este aparelho baixar uma foto de vários megabytes e
 * abri-la inteira na memória. `PaginasDaEstacao.ligar` troca só o desenho: cada página que o
 * documento entrega ganha um `render` que pede a imagem pronta ao backend (`api/pagina`), no
 * tamanho do canvas, e quem chama recebe uma tarefa com o mesmo contrato da do pdf.js.
 *
 * O que a estação não desenha, o pdf.js desenha aqui: uma falha numa página vale para ela, e a
 * falta do `pdftoppm` vale para o documento.
 */
(() => {
  'use strict';

  const MB = 1024 * 1024;
  // Uma página de texto tem poucos kilobytes, e o navegador a desenha antes de uma ida à estação.
  // Os dois limites separam disso o documento de fotos: o grande com páginas médias, e o de
  // qualquer tamanho com páginas enormes.
  const PESADO = { arquivo: 32 * MB, porPagina: 150 * 1024, paginaEnorme: MB };
  // Uma planta ou um mapa pesa pouco no disco e segundos no processador. A página que passa disto
  // no aparelho leva as seguintes para a estação.
  const LENTA_MS = 2000;

  const pesado = (bytes, paginas) => {
    const porPagina = bytes / Math.max(1, paginas);
    return porPagina > PESADO.paginaEnorme || (bytes > PESADO.arquivo && porPagina > PESADO.porPagina);
  };

  /**
   * O recorte do canvas nas coordenadas da página sem a rotação que a pessoa deu, e a matriz que
   * leva a imagem dele de volta ao canvas. `W` e `H` são os lados da página inteira como ela está
   * na tela, e `x`, `y`, `w`, `h` o pedaço dela que o canvas mostra.
   */
  function recortar(giro, W, H, x, y, w, h) {
    if (giro === 90) return { largura: H, altura: W, corte: [y, W - x - w, h, w], matriz: [0, 1, -1, 0, w, 0] };
    if (giro === 180) return { largura: W, altura: H, corte: [W - x - w, H - y - h, w, h], matriz: [-1, 0, 0, -1, w, h] };
    if (giro === 270) return { largura: H, altura: W, corte: [H - y - h, x, h, w], matriz: [0, -1, 1, 0, 0, h] };
    return { largura: W, altura: H, corte: [x, y, w, h], matriz: [1, 0, 0, 1, 0, 0] };
  }

  /**
   * Liga a estação às páginas de `doc`. `url({ n, largura, altura, recorte })` monta o endereço de
   * uma página, `bytes` é o tamanho do arquivo (0 quando ninguém sabe), e `permitida: false` deixa
   * o documento inteiro no aparelho.
   */
  function ligar(doc, { lib, url, bytes = 0, permitida = true }) {
    let ativa = permitida && pesado(bytes, doc.numPages);
    const prontas = new WeakSet();
    const pegar = doc.getPage.bind(doc);

    doc.getPage = async (n) => {
      const page = await pegar(n);
      if (!prontas.has(page)) {
        prontas.add(page);
        const noAparelho = page.render.bind(page);
        page.render = (params) => (ativa ? naEstacao(page, params, noAparelho) : medida(params, noAparelho));
      }
      return page;
    };

    function medida(params, noAparelho) {
      const tarefa = noAparelho(params);
      if (permitida) {
        const inicio = performance.now();
        tarefa.promise.then(() => { if (performance.now() - inicio > LENTA_MS) ativa = true; }, () => {});
      }
      return tarefa;
    }

    function naEstacao(page, params, noAparelho) {
      const { viewport } = params;
      const canvas = params.canvas || params.canvasContext.canvas;
      const [sx, , , sy, tx, ty] = params.transform || [1, 0, 0, 1, 0, 0];
      const r = recortar((viewport.rotation - page.rotate + 360) % 360,
        Math.round(viewport.width * sx), Math.round(viewport.height * sy),
        Math.max(0, Math.round(-tx)), Math.max(0, Math.round(-ty)), canvas.width, canvas.height);

      const pedido = new AbortController();
      let local = null;
      let cancelada = false;
      let recusar;
      const cancelamento = new Promise((_, nao) => { recusar = nao; });
      const tarefa = {
        onContinue: null,
        onError: null,
        get separateAnnots() { return local ? local.separateAnnots : false; },
        cancel(espera = 0) {
          if (cancelada) return;
          cancelada = true;
          if (local) { local.cancel(espera); return; }
          pedido.abort();
          const motivo = new lib.RenderingCancelledException(`Página ${page.pageNumber} cancelada`, espera);
          recusar(motivo);
          if (tarefa.onError) tarefa.onError(motivo);
        },
      };

      async function desenhar() {
        let imagem = null;
        try {
          const resposta = await fetch(url({
            n: page.pageNumber, largura: r.largura, altura: r.altura, recorte: r.corte.join(','),
          }), { signal: pedido.signal });
          if (resposta.status === 503) ativa = false;
          if (resposta.ok) imagem = await createImageBitmap(await resposta.blob());
        } catch { /* a rede ou a imagem: o aparelho desenha */ }
        if (cancelada) { if (imagem) imagem.close(); return; }
        if (!imagem) {
          local = noAparelho(params);
          local.onContinue = (seguir) => (tarefa.onContinue ? tarefa.onContinue(seguir) : seguir());
          local.onError = (e) => { if (tarefa.onError) tarefa.onError(e); };
          await local.promise;
          return;
        }
        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.setTransform(...r.matriz);
        ctx.drawImage(imagem, 0, 0, r.corte[2], r.corte[3]);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        imagem.close();
      }
      tarefa.promise = Promise.race([desenhar(), cancelamento]);
      return tarefa;
    }
  }

  window.PaginasDaEstacao = { ligar, pesado };
})();
