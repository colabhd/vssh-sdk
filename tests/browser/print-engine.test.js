'use strict';

// O motor de impressão de `examples/print-engine`, de pé e por HTTP, como o diálogo de impressão do
// ambiente fala com ele.
//
// Os casos do nome e do lugar do PDF usam um `chromium` de mentira no `PATH`: um script que anota a
// URL recebida e escreve um PDF. O último caso imprime com um Chrome de verdade, e se pula sem um.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { caminhoDoNavegador } = require('../../scripts/navegador.cjs');

const RAIZ = path.join(__dirname, '..', '..');
const MOTOR = path.join(RAIZ, 'examples', 'print-engine', 'backend', 'server.js');
const NODE_PATH = [process.env.NODE_PATH, path.join(RAIZ, 'runtime', 'node')].filter(Boolean).join(path.delimiter);
const TOKEN = 'tok-de-bancada';

let raiz;
before(() => { raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'vssh-print-')); });
after(() => { fs.rmSync(raiz, { recursive: true, force: true }); });

const DE_MENTIRA = `#!/bin/sh
for a in "$@"; do
  case "$a" in --print-to-pdf=*) saida="\${a#--print-to-pdf=}" ;; esac
  url="$a"
done
echo "$url" >> "$VSSH_APP_DATA_DIR/urls"
case "$url" in
  *falha*) echo "o motivo do chromium" >&2; exit 1 ;;
  *vazio*) exit 0 ;;
esac
sleep 0.2
printf '%%PDF-mentira' > "$saida"
`;

/** Uma pasta com um `chromium` nela: o script de mentira, ou um atalho para o Chrome `de`. */
function comChromium(nome, de) {
  const dir = path.join(raiz, nome);
  fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, 'chromium');
  if (de) fs.writeFileSync(bin, `#!/bin/sh\nexec '${de}' "$@"\n`); else fs.writeFileSync(bin, DE_MENTIRA);
  fs.chmodSync(bin, 0o755);
  return dir;
}

/** `blocos` é o maior arquivo que o motor grava, no papel do disco cheio. */
async function subir(nome, binarios, { blocos = 'unlimited' } = {}) {
  const dados = path.join(raiz, `dados-${nome}`);
  fs.mkdirSync(dados);
  const filho = spawn('/bin/sh', ['-c', `ulimit -f ${blocos}; exec "$0" "$@"`, process.execPath, MOTOR, '--tcp', '127.0.0.1:0'], {
    env: { PATH: `${binarios}${path.delimiter}/usr/bin${path.delimiter}/bin`, HOME: raiz, VSSH_APP_ID: 'print-engine', VSSH_APP_DATA_DIR: dados, VSSH_APP_TOKEN: TOKEN, NODE_PATH },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const porta = await new Promise((resolve, reject) => {
    let saida = '';
    const olhar = (d) => { saida += d; const m = /127\.0\.0\.1:(\d+)/.exec(saida); if (m) resolve(Number(m[1])); };
    filho.stdout.on('data', olhar);
    filho.stderr.on('data', olhar);
    filho.on('exit', (c) => reject(new Error(`o motor saiu com ${c}: ${saida}`)));
  });
  const pedir = async (rota, corpo) => {
    const r = await fetch(`http://127.0.0.1:${porta}${rota}`, {
      method: corpo === undefined ? 'GET' : 'POST', headers: { 'X-Vssh-App-Token': TOKEN },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    return [r.status, await r.json()];
  };
  return { dados, pedir, derrubar: () => new Promise((ok) => { filho.once('exit', ok); filho.kill(); }) };
}

test('o PDF nasce ao lado do original com um nome livre, e nenhum arquivo da pessoa é substituído', async () => {
  const motor = await subir('nomes', comChromium('mentira'));
  try {
    const casa = path.join(raiz, 'casa');
    fs.mkdirSync(casa);
    const html = path.join(casa, 'relatório #1 50%.html');
    fs.writeFileSync(html, '<p>oi</p>');
    fs.writeFileSync(path.join(casa, 'relatório #1 50%.pdf'), 'o PDF da pessoa');

    // Duas impressões do mesmo arquivo ao mesmo tempo ficam com nomes diferentes.
    const juntas = await Promise.all([motor.pedir('/render', { origem: html }), motor.pedir('/render', { origem: html })]);
    assert.deepEqual(juntas.map(([, r]) => r.ok), [true, true], JSON.stringify(juntas));
    assert.deepEqual(juntas.map(([, r]) => path.basename(r.caminho)).sort(), ['relatório #1 50% (2).pdf', 'relatório #1 50% (3).pdf']);
    assert.equal(fs.readFileSync(path.join(casa, 'relatório #1 50%.pdf'), 'utf8'), 'o PDF da pessoa');
    // O chromium recebeu o arquivo, com o `#` e o `%` do nome escapados.
    const [url] = fs.readFileSync(path.join(motor.dados, 'urls'), 'utf8').split('\n');
    assert.equal(require('node:url').fileURLToPath(url), html);

    // Um PDF já é o resultado, e continua com os bytes dele.
    const pdf = path.join(casa, 'pronto.pdf');
    fs.writeFileSync(pdf, 'o original');
    assert.deepEqual(await motor.pedir('/render', { origem: pdf }), [200, { ok: true, caminho: pdf }]);
    assert.equal(fs.readFileSync(pdf, 'utf8'), 'o original');

    // A falha diz o motivo, e o destino que já existia não passa por resultado dela.
    const destino = path.join(casa, 'antigo.pdf');
    fs.writeFileSync(destino, 'de ontem');
    for (const [nome, motivo] of [['falha', 'falhou'], ['vazio', 'vazio']]) {
      const origem = path.join(casa, `${nome}.html`);
      fs.writeFileSync(origem, 'x');
      const [, r] = await motor.pedir('/render', { origem, destino });
      assert.equal(r.ok, false);
      assert.equal(r.motivo, motivo);
      if (nome === 'falha') assert.equal(r.detalhe, 'o motivo do chromium');
    }
    assert.equal(fs.readFileSync(destino, 'utf8'), 'de ontem');
    // Nenhuma pasta de impressão sobra nos dados do app.
    assert.deepEqual(fs.readdirSync(motor.dados).filter((f) => f.startsWith('impressao-')), []);

    // Um pedido fora do contrato responde, e o motor continua de pé.
    assert.equal((await motor.pedir('//'))[0], 404);
    assert.deepEqual(await motor.pedir('/render', null), [400, { ok: false, motivo: 'json' }]);
    assert.deepEqual((await motor.pedir('/render', { origem: path.join(casa, 'x.docx') }))[1].motivo, 'tipo-nao-suportado');
    assert.equal((await motor.pedir('/saude'))[1].ok, true);
  } finally { await motor.derrubar(); }
});

test('sem espaço, o PDF que já estava no destino continua inteiro, e nenhuma metade sobra na pasta', async () => {
  const motor = await subir('cheio', comChromium('mentira'), { blocos: 64 });
  try {
    const casa = path.join(raiz, 'cheio');
    fs.mkdirSync(casa);
    const grande = path.join(casa, 'grande.pdf');
    fs.writeFileSync(grande, Buffer.alloc(300_000, 'g'));
    const destino = path.join(casa, 'antigo.pdf');
    fs.writeFileSync(destino, 'de ontem', { mode: 0o600 });
    const [, cheio] = await motor.pedir('/render', { origem: grande, destino });
    assert.equal(cheio.ok, false, JSON.stringify(cheio));
    assert.equal(cheio.motivo, 'falhou');
    assert.equal(fs.readFileSync(destino, 'utf8'), 'de ontem');
    assert.deepEqual(fs.readdirSync(casa).sort(), ['antigo.pdf', 'grande.pdf']);

    // Um PDF que cabe toma o lugar pelo link, e o arquivo guarda as permissões dele.
    const pequeno = path.join(casa, 'pequeno.pdf');
    fs.writeFileSync(pequeno, 'o novo');
    const link = path.join(casa, 'link.pdf');
    fs.symlinkSync(destino, link);
    assert.deepEqual(await motor.pedir('/render', { origem: pequeno, destino: link }), [200, { ok: true, caminho: link }]);
    assert.equal(fs.readFileSync(destino, 'utf8'), 'o novo');
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
    assert.equal(fs.statSync(destino).mode & 0o777, 0o600);
  } finally { await motor.derrubar(); }
});

const chrome = caminhoDoNavegador();
test('um Chrome de verdade imprime a página num PDF', { skip: chrome ? false : 'nenhum Chrome nesta máquina (VSSH_TEST_CHROME aponta um)' }, async () => {
  const motor = await subir('chrome', comChromium('de-verdade', chrome));
  try {
    const origem = path.join(raiz, 'página.html');
    fs.writeFileSync(origem, '<!doctype html><meta charset="utf-8"><h1>Olá</h1>');
    assert.equal((await motor.pedir('/capabilities'))[1].ok, true);
    const [, r] = await motor.pedir('/render', { origem });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(fs.readFileSync(r.caminho).subarray(0, 5).toString(), '%PDF-');
  } finally { await motor.derrubar(); }
});
