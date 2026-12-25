'use strict';

// A Lupa com um PDF escaneado, num Chrome de verdade e com o backend dela de pé.
//
// O documento tem uma foto de 2 MB por página. O que se mede é o que a pessoa vê (as cores dos
// quatro cantos da foto, que uma rotação ou um recorte errado troca de lugar) e o que ela paga (os
// bytes do arquivo que a página leu). A frente daqui serve o arquivo com Range, no papel do portal,
// e conta. A conta também é quem segura as alterações no pdf.js, que `vendor/pdfjs/ALTERACOES.md`
// descreve: sem elas, o texto e a busca baixam as fotos.
//
// O mesmo documento abre depois numa estação sem o `pdftoppm`, e aí quem desenha é o pdf.js.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, before, after } = require('node:test');

const { abrirNavegador, caminhoDoNavegador, motivoDoSkip } = require('../../scripts/navegador.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const APP = path.join(ROOT, 'examples', 'lupa');
const PAGINAS = 12;
const LADO = [700, 1000];
const FOTO = LADO[0] * LADO[1] * 3;
const MB = 1024 * 1024;

const tem = (programa, opcao) => !spawnSync(programa, [opcao], { stdio: 'ignore' }).error;
const pular = !caminhoDoNavegador() ? motivoDoSkip()
  : !tem('python3', '--version') ? 'sem python3 nesta máquina'
  : !fs.existsSync(path.join(ROOT, 'api', 'vssh.js')) ? 'sem o SDK web em api/' : false;
const semTesseract = pular || (!tem('pdftoppm', '-v') ? 'sem o pdftoppm (poppler-utils) nesta máquina'
  : !tem('tesseract', '--version') ? 'sem o tesseract (tesseract-ocr) nesta máquina'
  : spawnSync('python3', ['-c', 'import PIL']).status ? 'sem o Pillow nesta máquina' : false);
const semPoppler = pular || (tem('pdftoppm', '-v') ? false : 'sem o pdftoppm (poppler-utils) nesta máquina');

/** Um PDF com uma foto sem compressão por página e o texto invisível que um OCR deixaria por cima. */
function escaneado(destino) {
  const [w, h] = LADO;
  const foto = Buffer.alloc(FOTO);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Vermelho e verde em cima, azul e amarelo embaixo.
      const cor = y < h / 2 ? (x < w / 2 ? [220, 0, 0] : [0, 160, 0]) : (x < w / 2 ? [0, 0, 220] : [230, 220, 0]);
      foto.set(cor, (y * w + x) * 3);
    }
  }
  const partes = [Buffer.from('%PDF-1.7\n')];
  const onde = [];
  let pos = partes[0].length;
  const objeto = (n, ...corpo) => {
    onde[n] = pos;
    for (const p of [`${n} 0 obj\n`, ...corpo, '\nendobj\n']) {
      const b = Buffer.isBuffer(p) ? p : Buffer.from(p, 'latin1');
      partes.push(b);
      pos += b.length;
    }
  };
  objeto(1, '<</Type/Catalog/Pages 2 0 R>>');
  objeto(3, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>');
  const kids = [];
  for (let i = 0; i < PAGINAS; i++) {
    const n = 4 + i * 3;
    kids.push(`${n} 0 R`);
    // A folha é maior que a página: quem desenha pela folha, e não pelo corte, desloca a foto.
    objeto(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 800 900]/CropBox[100 50 520 650]/Contents ${n + 1} 0 R`
      + `/Resources<</Font<</F 3 0 R>>/XObject<</I ${n + 2} 0 R>>>>>>`);
    const c = `q 420 0 0 600 100 50 cm /I Do Q BT 3 Tr /F 12 Tf 150 500 Td (palavra${i + 1}x) Tj ET`;
    objeto(n + 1, `<</Length ${c.length}>>stream\n${c}\nendstream`);
    objeto(n + 2, `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8`
      + `/Length ${FOTO}>>stream\n`, foto, '\nendstream');
  }
  objeto(2, `<</Type/Pages/Count ${PAGINAS}/Kids[${kids.join(' ')}]>>`);
  const tabela = [`xref\n0 ${onde.length}\n0000000000 65535 f \n`];
  for (let n = 1; n < onde.length; n++) tabela.push(`${String(onde[n]).padStart(10, '0')} 00000 n \n`);
  partes.push(Buffer.from(`${tabela.join('')}trailer <</Size ${onde.length}/Root 1 0 R>>\nstartxref\n${pos}\n%%EOF`));
  fs.writeFileSync(destino, Buffer.concat(partes));
}

let tmp, pdf, navegador;
before(async () => {
  if (pular) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lupa-pesado-'));
  pdf = path.join(tmp, 'escaneado.pdf');
  escaneado(pdf);
  navegador = await abrirNavegador();
});
after(async () => {
  if (navegador) await navegador.fechar();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

/** A Lupa aberta no documento. `caminhoDosProgramas` é o `PATH` do backend dela. */
async function abrirNaLupa(caminhoDosProgramas, arquivo = pdf) {
  const { subirBackend, subirFrente } = await import('../../scripts/janela-de-bancada.mjs');
  const manifesto = JSON.parse(fs.readFileSync(path.join(APP, 'vssh-app.json'), 'utf8'));
  const casa = fs.mkdtempSync(path.join(tmp, 'casa-'));
  const antes = process.env.PATH;
  if (caminhoDosProgramas) process.env.PATH = caminhoDosProgramas;
  let backend;
  try { backend = await subirBackend(APP, manifesto, casa, casa); } finally { process.env.PATH = antes; }
  const quadro = await subirFrente(backend.url, 1000, 700, []);

  const conta = { lidos: 0, paginas: [], textos: [] };
  const frente = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://lupa');
    if (u.pathname === '/_sdk/fs/read') {
      const { size } = fs.statSync(arquivo);
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      const de = m ? Number(m[1]) : 0;
      const ate = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      res.writeHead(m ? 206 : 200, {
        'content-type': arquivo.endsWith('.pdf') ? 'application/pdf' : 'image/png', 'accept-ranges': 'bytes', 'content-length': ate - de + 1,
        ...(m ? { 'content-range': `bytes ${de}-${ate}/${size}` } : {}),
      });
      const fluxo = fs.createReadStream(arquivo, { start: de, end: ate });
      // O pdf.js abre o documento com um pedido do arquivo inteiro e o larga ao ver que a frente
      // aceita Range. O que já estava no cano nessa hora varia com a máquina e fica fora da conta.
      if (m) fluxo.on('data', (d) => { conta.lidos += d.length; });
      res.on('close', () => fluxo.destroy());
      fluxo.pipe(res);
      return;
    }
    const pedido = http.request({
      host: '127.0.0.1', port: quadro.address().port, path: req.url, method: req.method, headers: req.headers,
    }, (r) => {
      if (u.pathname === '/app/api/pagina') conta.paginas.push(r.statusCode);
      if (u.pathname === '/app/api/texto') conta.textos.push(Number(u.searchParams.get('n')));
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    pedido.on('error', () => res.destroy());
    res.on('close', () => pedido.destroy());
    req.pipe(pedido);
  });
  await new Promise((ok) => frente.listen(0, '127.0.0.1', ok));

  const pagina = await navegador.novaPagina(
    `http://127.0.0.1:${frente.address().port}/app/?caminho=${encodeURIComponent(arquivo)}`);
  const ate = async (expressao, oQue) => {
    const fim = Date.now() + 30000;
    for (;;) {
      const v = await pagina.avaliar(expressao);
      if (v) return v;
      if (Date.now() > fim) assert.fail(`${oQue}: não aconteceu em 30 s`);
      await new Promise((r) => setTimeout(r, 60));
    }
  };
  // As cores no meio de cada quadrante da página `n`, na ordem da leitura, lidas do último canvas
  // dela que cobre o ponto (com zoom, o do recorte fica por cima).
  const cores = (n) => `(() => {
    const p = document.querySelector('.pdfViewer .page[data-page-number="${n}"]');
    if (!p || p.classList.contains('loadingIcon') || !p.querySelector('canvas')) return '';
    const area = p.querySelector('.canvasWrapper').getBoundingClientRect();
    const nome = (r, g, b) => r > 180 && g > 170 ? 'amarelo' : r > 150 && g < 90 ? 'vermelho'
      : g > 110 && r < 90 ? 'verde' : b > 150 && r < 90 ? 'azul' : 'nada';
    const ponto = (fx, fy) => {
      const x = area.left + area.width * fx, y = area.top + area.height * fy;
      let cor = 'nada';
      for (const c of p.querySelectorAll('canvas')) {
        const r = c.getBoundingClientRect();
        if (!c.width || x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
        const d = c.getContext('2d').getImageData(
          Math.floor((x - r.left) * c.width / r.width), Math.floor((y - r.top) * c.height / r.height), 1, 1).data;
        cor = nome(d[0], d[1], d[2]);
      }
      return cor;
    };
    return [ponto(.25, .25), ponto(.75, .25), ponto(.25, .75), ponto(.75, .75)].join(' ');
  })()`;
  return {
    pagina, conta, ate,
    verCores: (n, esperadas, oQue) => ate(`${cores(n)} === ${JSON.stringify(esperadas)}`, `${oQue}: ${esperadas}`),
    async fechar() {
      frente.closeAllConnections(); quadro.closeAllConnections();
      await Promise.all([frente, quadro].map((s) => new Promise((ok) => s.close(ok))));
      await new Promise((ok) => { backend.proc.once('exit', ok); backend.proc.kill(); });
    },
  };
}

const EM_PE = 'vermelho verde azul amarelo';

test('a estação desenha as páginas de um escaneado, e as fotos não são baixadas', { skip: semPoppler, timeout: 120000 }, async () => {
  const lupa = await abrirNaLupa();
  try {
    const { pagina, conta, ate, verCores } = lupa;
    await verCores(1, EM_PE, 'a primeira página');
    await ate(`document.querySelector('.page[data-page-number="1"] .textLayer')?.textContent.includes('palavra1x')`,
      'o texto da primeira página fica selecionável');

    // O salto para o fim do documento, e a busca, que passa pelo texto de todas as páginas.
    await pagina.avaliar(`(() => { const c = document.getElementById('pdf-pagina'); c.value = '11'; c.dispatchEvent(new Event('change')); })()`);
    await verCores(11, EM_PE, 'a página do salto');
    await pagina.avaliar(`(() => { document.getElementById('btn-buscar').click();
      const c = document.getElementById('busca-campo'); c.value = 'palavra7x'; c.dispatchEvent(new Event('input')); })()`);
    await ate(`document.getElementById('busca-contagem').textContent === '1 de 1'`, 'a busca acha a palavra da página 7');
    await ate(`document.getElementById('pdf-pagina').value === '7'`, 'a busca leva à página 7');
    await verCores(7, EM_PE, 'a página da busca');

    // Um giro de cada: o canto de cima à esquerda passa pelos quatro cantos.
    for (const giradas of ['azul vermelho amarelo verde', 'amarelo azul verde vermelho', 'verde amarelo vermelho azul', EM_PE]) {
      await pagina.avaliar(`document.getElementById('btn-girar').click()`);
      await verCores(7, giradas, 'a página girada');
    }

    // As miniaturas da lateral saem da estação também.
    await pagina.avaliar(`document.getElementById('btn-lateral').click()`);
    await ate(`document.querySelectorAll('#pdf-miniaturas .folha canvas').length >= 3`, 'as miniaturas das páginas');
    await pagina.avaliar(`document.querySelector('#pdf-miniaturas [aria-label="Página 6"]').click()`);
    await ate(`document.getElementById('pdf-pagina').value === '6'`, 'o clique na miniatura leva à página');

    // Com o zoom alto a página inteira não cabe num canvas, e a estação desenha só o recorte à vista.
    await pagina.avaliar(`(() => { for (let i = 0; i < 14; i++) document.getElementById('btn-mais').click(); })()`);
    await ate(`document.querySelectorAll('.page[data-page-number="6"] canvas').length === 2`, 'o recorte por cima da página');
    await pagina.avaliar(`(() => { const r = document.getElementById('pdf-rolagem');
      const p = document.querySelector('.page[data-page-number="6"]');
      r.scrollTop = p.offsetTop + p.clientHeight / 2 - r.clientHeight / 2;
      r.scrollLeft = p.offsetLeft + p.clientWidth / 2 - r.clientWidth / 2; })()`);
    // No centro da página os quatro quadrantes se encontram: um recorte deslocado erra os lados.
    await ate(`(() => {
      const p = document.querySelector('.page[data-page-number="6"]');
      const c = [...p.querySelectorAll('canvas')][1];
      if (!c || p.classList.contains('loadingIcon')) return false;
      const a = p.querySelector('.canvasWrapper').getBoundingClientRect(), r = c.getBoundingClientRect();
      const em = (dx, dy) => [...c.getContext('2d').getImageData(
        Math.round((a.left + a.width / 2 + dx - r.left) * c.width / r.width),
        Math.round((a.top + a.height / 2 + dy - r.top) * c.height / r.height), 1, 1).data];
      const [vm, vd, az, am] = [em(-12, -12), em(12, -12), em(-12, 12), em(12, 12)];
      return vm[0] > 180 && vm[1] < 90 && vd[1] > 110 && vd[0] < 90 && az[2] > 150 && az[0] < 90 && am[0] > 180 && am[1] > 170;
    })()`, 'o recorte no lugar certo');

    assert.ok(conta.paginas.length > 0 && conta.paginas.every((s) => s === 200), `a estação respondeu ${conta.paginas}`);
    // O documento inteiro tem 24 MB. A abertura, o salto e a busca nas 12 páginas leem os
    // dicionários e o texto delas, em pedaços de 64 KB.
    assert.ok(conta.lidos < FOTO, `a página leu ${(conta.lidos / MB).toFixed(1)} MB do arquivo, mais do que uma foto`);
  } finally { await lupa.fechar(); }
});

test('sem o pdftoppm na estação, o pdf.js desenha o mesmo documento', { skip: pular, timeout: 60000 }, async () => {
  const programas = path.join(tmp, 'so-python');
  fs.mkdirSync(programas);
  const python = spawnSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).stdout.trim();
  fs.symlinkSync(python, path.join(programas, 'python3'));
  const lupa = await abrirNaLupa(programas);
  try {
    await lupa.verCores(1, EM_PE, 'a primeira página');
    assert.equal(lupa.conta.paginas[0], 503);
    const pedidas = lupa.conta.paginas.length;
    await lupa.pagina.avaliar(`(() => { const c = document.getElementById('pdf-pagina'); c.value = '9'; c.dispatchEvent(new Event('change')); })()`);
    await lupa.verCores(9, EM_PE, 'a página do salto');
    assert.equal(lupa.conta.paginas.length, pedidas, 'depois do 503 a Lupa não pergunta de novo');
  } finally { await lupa.fechar(); }
});

test('o texto de uma página escaneada se seleciona no lugar em que está, a busca lê o documento, e a ficha lê uma foto', { skip: semTesseract, timeout: 120000 }, async () => {
  // Cinco folhas que são só imagem, cada uma com o número dela por extenso, na metade de baixo.
  const digitalizado = path.join(tmp, 'digitalizado.pdf');
  const recibo = path.join(tmp, 'recibo.png');
  const feito = spawnSync('python3', ['-c', `
import sys
from PIL import Image, ImageDraw, ImageFont
def folha(linhas):
    im = Image.new("L", (1240, 1754), 250)
    d = ImageDraw.Draw(im)
    for i, t in enumerate(linhas):
        d.text((200, 900 + i * 80), t, fill=30, font=ImageFont.load_default(40))
    return im
nomes = ["Primeira", "Segunda", "Terceira", "Quarta", "Quinta"]
fs = [folha([n + " folha do contrato", "assinado em outubro"]) for n in nomes]
fs[0].save(sys.argv[1], save_all=True, append_images=fs[1:], resolution=150)
folha(["Recibo de pagamento", "Valor total 1250"]).save(sys.argv[2])
`, digitalizado, recibo], { encoding: 'utf8' });
  assert.equal(feito.status, 0, feito.stderr);

  const lupa = await abrirNaLupa(null, digitalizado);
  try {
    const { pagina, conta, ate } = lupa;
    const camada = `document.querySelector('.page[data-page-number="1"] .textLayer')`;
    await ate(`${camada}?.textContent.includes('Primeira folha')`, 'o texto da primeira página');
    // "Primeira" foi escrita a 200 e 900 de uma folha de 1240 por 1754.
    const onde = await pagina.avaliar(`(() => {
      const p = document.querySelector('.page[data-page-number="1"] .canvasWrapper').getBoundingClientRect();
      const s = [...${camada}.querySelectorAll('span')].find((e) => e.textContent.trim() === 'Primeira').getBoundingClientRect();
      return { x: (s.left - p.left) / p.width, y: (s.top + s.height / 2 - p.top) / p.height, w: s.width / p.width };
    })()`);
    assert.ok(Math.abs(onde.x - 200 / 1240) < 0.02 && Math.abs(onde.y - 925 / 1754) < 0.02 && onde.w > 0.08 && onde.w < 0.22,
      `a palavra está em ${JSON.stringify(onde)}`);
    const sobra = await pagina.avaliar(`(() => {
      const [a, b] = [${camada}, document.querySelector('.page[data-page-number="1"] canvas')].map((e) => e.getBoundingClientRect());
      return Math.abs(a.right - b.right) + Math.abs(a.bottom - b.bottom);
    })()`);
    assert.ok(sobra < 2, `a camada de texto e o desenho diferem em ${sobra} px`);
    assert.ok(!conta.textos.includes(5), 'sem busca, a página longe da tela não é lida');

    await pagina.avaliar(`(() => { document.getElementById('btn-buscar').click();
      const c = document.getElementById('busca-campo'); c.value = 'quinta folha'; c.dispatchEvent(new Event('input')); })()`);
    await ate(`document.getElementById('busca-contagem').textContent === '1 de 1'`, 'a busca acha a folha 5');
    await ate(`document.getElementById('pdf-pagina').value === '5'`, 'a busca leva à folha 5');
    await ate(`document.querySelector('.page[data-page-number="5"] .textLayer .highlight.selected')?.textContent.toLowerCase().startsWith('quinta')`,
      'a ocorrência fica destacada');
  } finally { await lupa.fechar(); }

  const foto = await abrirNaLupa(null, recibo);
  try {
    await foto.ate(`!document.getElementById('barra').hidden`, 'a foto aberta');
    await foto.pagina.avaliar(`document.getElementById('btn-info').click()`);
    await foto.ate(`document.getElementById('btn-ler-texto').offsetParent !== null`, 'a ficha oferece a leitura');
    await foto.pagina.avaliar(`document.getElementById('btn-ler-texto').click()`);
    await foto.ate(`document.getElementById('info-texto-lido').textContent.includes('Valor total 1250')`, 'o texto do recibo');
  } finally { await foto.fechar(); }
});
