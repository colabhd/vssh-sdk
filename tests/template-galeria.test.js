// A galeria do `hello-vssh-app-node` — as junções que ninguém vê quebrar.
//
// Este template é duas coisas ao mesmo tempo: o ponto de partida de um app novo E a galeria que se
// instala num servidor para conferir, à mão, se o ambiente faz o que a documentação diz. Por isso
// ele é o único lugar do repositório onde uma peça pode apodrecer sem que nada acuse: marcação,
// comportamento e rotas moram em três arquivos, e um `id` renomeado num deles não é erro em
// lugar nenhum — é um botão que não faz nada, ou uma peça que nunca escreve resposta.
//
// "Botão que não faz nada" não é detalhe cosmético neste projeto: é o defeito que se
// removeu da taskbar do shell, com o argumento de que um controle que não morde é pior que a
// ausência dele, porque ensina a pessoa a não confiar em controle nenhum. Uma galeria com uma peça
// morta mente sobre o ambiente — que é justamente o que ela existe para medir.
//
// O que este arquivo NÃO faz: julgar se a peça funciona. Isso é do servidor de verdade e das mãos
// de quem instala. Aqui se mede só que os três lados falam do mesmo.

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..', 'templates', 'hello-vssh-app-node');

// `\r\n` → `\n` na leitura. Um checkout Windows (`core.autocrlf=true`, padrão do Git for Windows)
// traz CRLF, e qualquer recorte por `\n}\n` devolve −1 ali: o `slice` vai até o fim do arquivo,
// o `new Function` compila meio repositório e o erro que aparece é sobre um símbolo que não tem
// nada a ver com a peça sendo medida. Verde no CI, indecifrável na máquina de quem escreve.
const ler = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8').replace(/\r\n/g, '\n');

const HTML = ler('frontend/index.html');
const JS = ler('frontend/galeria.js');
const SERVER = ler('backend/server.js');

// Comentário de HTML fora antes de qualquer contagem: a marcação desta galeria é metade prosa, e
// um trecho de exemplo dentro de `<!-- -->` viraria um id que ninguém declarou.
const SEM_COMENTARIOS = HTML.replace(/<!--[\s\S]*?-->/g, '');

/** Os ids que o HTML declara, por tipo de elemento. */
function idsDoHtml(tag) {
  return [...SEM_COMENTARIOS.matchAll(new RegExp(`<${tag}[^>]*\\sid="([^"]+)"`, 'g'))].map((m) => m[1]);
}

/**
 * Todo id da marcação, seja qual for a tag.
 *
 * Uma lista de tags deixaria de fora, sem avisar, o id de uma tag nova.
 */
function todosOsIds() {
  return [...SEM_COMENTARIOS.matchAll(/<[a-z][\w-]*\b[^>]*\sid="([^"]+)"/gi)].map((m) => m[1]);
}

/** Os ids que o comportamento procura, via o `$()` do arquivo. */
const idsDoJs = new Set([...JS.matchAll(/\$\('([^']+)'\)|escrever\('([^']+)'|falhar\('([^']+)'/g)]
  .map((m) => m[1] || m[2] || m[3]));

test('todo id que a galeria procura existe na marcação', () => {
  // Qualquer elemento com id serve — ver `todosOsIds()` sobre por que a lista de tags saiu.
  const noHtml = new Set(todosOsIds());
  for (const id of idsDoJs) {
    assert.ok(noHtml.has(id),
      `galeria.js procura '#${id}' e a marcação não tem: a peça fica muda, sem erro nenhum`);
  }
});

test('todo botão da marcação é ligado a alguma coisa', () => {
  for (const id of idsDoHtml('button')) {
    assert.ok(idsDoJs.has(id),
      `o botão '#${id}' não é ligado por galeria.js — botão que não faz nada ensina a não clicar em botão nenhum`);
  }
});

test('toda peça tem onde escrever a resposta', () => {
  // Um `<pre>` sem ninguém que escreva nele fica vazio para sempre, e quem instalou conclui
  // que a capacidade não existe naquele servidor.
  for (const id of idsDoHtml('pre')) {
    assert.ok(idsDoJs.has(id), `o '#${id}' nunca recebe texto: a peça parece quebrada no ambiente`);
  }
});

// O que o backend injeta (o SDK em `_sdk/vssh.js`, o Tuff, o `galeria.js` carimbado) não é
// medido aqui. Ler a lista do fonte diria só que uma linha existe; o que importa é o HTML servido,
// e quem o mede é `tests/browser/template-fora-do-ambiente.test.js`, com o backend de pé e um
// Chrome aberto na página, e o smoke do `ci.yml`, que sobe os dois templates num socket e lê as
// tags com `curl`.

/**
 * O runtime `vssh` que o backend importa: o do `NODE_PATH` (a fonte, numa máquina com o
 * `vssh-sso` ao lado, ou o que `scripts/ambiente-de-dev.sh` exporta), e a cópia gerada em
 * `runtime/node/vssh` deste checkout quando não há outro. `null` num checkout esparso sem ela.
 */
function runtime() {
  try { return require('vssh'); } catch { /* sem NODE_PATH */ }
  try { return require(path.join(__dirname, '..', 'runtime', 'node', 'vssh')); } catch { return null; }
}

test('tudo que o backend pede ao runtime existe nele, e todo módulo que ele pega é usado', (t) => {
  // A junção: um lado é o que o template pede (`servidor.escutar`, `web.TUFF_BASE`,
  // `avisos.bandeja`), o outro é o que o pacote `vssh` de verdade exporta. Um nome renomeado no
  // runtime, ou escrito errado aqui, não é erro em lugar nenhum até o app subir num servidor: um
  // `TypeError: avisos.bandeija is not a function` no primeiro clique da bandeja, e só nele.
  //
  // O outro lado da mesma junção: um módulo pego do barril e nunca usado ensinaria pelo import
  // uma coisa que o código não faz, e o template é o arquivo de onde todo app novo nasce.
  const vssh = runtime();
  if (!vssh) { t.skip('sem o runtime `vssh` neste checkout (NODE_PATH ou runtime/node)'); return; }

  const m = SERVER.match(/const \{([^}]+)\} = require\('vssh'\)/);
  assert.ok(m, 'o backend parou de pegar módulos do barril `vssh`: o teste ficou obsoleto');
  const modulos = m[1].split(',').map((x) => x.trim()).filter(Boolean);
  assert.ok(modulos.length >= 5, 'o backend usa menos de cinco módulos do runtime: o teste ficou obsoleto');

  for (const modulo of modulos) {
    assert.ok(modulo in vssh, `o backend pega '${modulo}' de require('vssh') e o runtime não tem esse módulo`);
    // `(?<![\w.-])`: o `app.invalid` de `http://vssh-app.invalid` não é um uso do módulo `app`.
    const pedidos = new Set([...SERVER.matchAll(new RegExp(`(?<![\\w.-])${modulo}\\.([A-Za-z_]\\w*)`, 'g'))].map((x) => x[1]));
    assert.ok(pedidos.size >= 1, `o backend pega '${modulo}' do runtime e nunca o usa`);
    for (const nome of pedidos) {
      assert.ok(nome in vssh[modulo],
        `o backend chama '${modulo}.${nome}' e o runtime não exporta isso: quebraria no servidor, na primeira chamada`);
    }
  }
});

test('toda rota que a galeria chama existe no backend', () => {
  const chamadas = new Set([
    ...[...JS.matchAll(/fetch\('([^']+)'/g)].map((m) => m[1]),
    ...[...JS.matchAll(/EventSource\('([^']+)'/g)].map((m) => m[1]),
  ]);
  assert.ok(chamadas.size >= 4, 'a galeria parou de chamar o próprio backend — o teste ficou obsoleto');

  for (const chamada of chamadas) {
    // URL relativa, sempre: com barra no começo o app pediria à raiz do portal, não a si mesmo.
    assert.ok(!chamada.startsWith('/'),
      `'${chamada}' começa com barra: sob /<serverId>/proxy/app/<id>/ isso aponta para o portal, não para o app`);
    // O que o backend compara é o `pathname`; a query é parâmetro daquela mesma rota. Sem separar,
    // uma chamada legítima (`api/tarefa-longa?lento=1`) reprovava contra o `if` que a atende.
    const rota = chamada.split('?')[0];
    assert.ok(SERVER.includes(`'/${rota}'`),
      `a galeria chama '${rota}' e o backend não atende esse caminho`);
  }
});

test('a janela extra abre a rota que o próprio app sabe atender', () => {
  // A junção mais fácil de quebrar sem sinal: o botão pede uma rota, e é o MESMO arquivo que
  // decide o que fazer com ela. Renomeie um dos dois e a janela extra abre… a galeria inteira de
  // novo. Nada falha, nada avisa, e a demonstração passa a provar o contrário do que afirma —
  // porque uma cópia é exatamente o que ela existe para NÃO ser.
  const pedido = JS.match(/vssh\.janela\.abrir\('\?([a-z]+)=/)?.[1];
  assert.ok(pedido, 'ninguém mais pede a janela extra — o botão perdeu o que demonstrar');
  assert.match(JS, new RegExp(`URLSearchParams\\(location\\.search\\)\\.has\\('${pedido}'\\)`),
    `a galeria pede '?${pedido}=' e não trata esse parâmetro: a janela extra abriria uma cópia`);
});

// A demonstração de "um backend, N janelas" NÃO é medida aqui, e isso é escolha.
//
// A afirmação dela — quem clica não é quem escuta — só existe com dois clientes conectados ao mesmo
// processo, e é exatamente o que o smoke do `ci.yml` faz: abre um SSE, faz o POST por fora, e cobra
// que o contador chegou a quem não clicou.

// ─── O que o ambiente decidiu por este app ────────────────────────────────────
//
// A peça mais fácil de estragar da galeria, porque estragá-la não quebra nada: bastaria devolver o
// valor do segredo junto com o resto e a demonstração continuaria "funcionando" — só teria virado
// exatamente o hábito que ela existe para ensinar a não ter.

test('o backend NUNCA devolve o valor do segredo', () => {
  // Medido EXECUTANDO a função, e não lendo o texto dela. A resposta da função não tem essa
  // ambiguidade.
  const i = SERVER.indexOf('function segredo()');
  assert.ok(i > 0, 'não achei a função do segredo — o teste ficou obsoleto');
  // `+2` inclui o `}` que fecha a função — sem ele o corpo fica sem fechamento e o `new Function`
  // devolve um erro de sintaxe que não diz nada sobre o que se queria medir.
  const corpo = SERVER.slice(i, SERVER.indexOf('\n}\n', i) + 2);
  const fn = new Function('crypto', 'process', `${corpo}\nreturn segredo;`)(
    require('node:crypto'), { env: { HELLO_SEGREDO: 'sk-nao-pode-vazar-9f8e7d' } });

  const r = fn();
  assert.equal(r.definido, true);
  assert.ok(!JSON.stringify(r).includes('sk-nao-pode-vazar'),
    'o valor do segredo atravessou a rota — é assim que uma credencial vai parar no log de alguém');
  assert.equal(r.tamanho, 'sk-nao-pode-vazar-9f8e7d'.length);
  assert.match(r.sha256, /^[0-9a-f]{12}$/,
    'o prefixo de hash sumiu: sem ele não dá para responder "é o mesmo que eu guardei?"');

  // E a ausência é a outra metade: sem segredo, a peça tem de DIZER o que fazer.
  const vazio = new Function('crypto', 'process', `${corpo}\nreturn segredo;`)(
    require('node:crypto'), { env: {} },
  )();
  assert.equal(vazio.definido, false);
  assert.match(vazio.leitura, /reinicie/i);
});

test('guardado no cofre e ausente do ambiente é o TERCEIRO estado — não "nada guardado"', () => {
  // A pessoa guarda, reabre a janela, e a peça diz que não há nada no ambiente. Reabrir a janela
  // não reinicia o processo — a janela é uma view, o backend continua o mesmo —, e o ambiente de um
  // processo é fixado no start.
  //
  // Olhando só `process.env`, "nunca guardado" e "guardado depois deste processo subir" dão a
  // MESMA resposta. E a segunda é a única em que a pessoa fez tudo certo, o que a torna a mais
  // cara de diagnosticar: ela conclui que o cofre não funciona.
  const os = require('node:os'); const fsr = require('node:fs'); const p = require('node:path');
  const dir = fsr.mkdtempSync(p.join(os.tmpdir(), 'vssh-seg-'));
  try {
    fsr.mkdirSync(p.join(dir, 'data'));
    fsr.writeFileSync(p.join(dir, 'secrets.json'), JSON.stringify({ HELLO_SEGREDO: 'sk-x' }));
    const i = SERVER.indexOf('function segredo()');
    const corpo = SERVER.slice(i, SERVER.indexOf('\n}\n', i) + 2);
    const r = new Function('crypto', 'path', 'require', 'process', `${corpo}\nreturn segredo;`)(
      require('node:crypto'), p, require, { env: { VSSH_APP_DATA_DIR: p.join(dir, 'data') } },
    )();
    assert.equal(r.definido, false);
    assert.equal(r.noCofre, true, 'a peça não olha o cofre em disco: o estado do meio some');
    assert.match(r.leitura, /J[ÁA] EST[ÁA] GUARDADO/,
      'a peça diz "nada guardado" para um segredo que ESTÁ guardado — e a pessoa conclui que o cofre falhou');
    // E só as chaves: o valor não pode aparecer em lugar nenhum da resposta.
    assert.ok(!JSON.stringify(r).includes('sk-x'), 'a peça leu o VALOR do cofre em disco');
  } finally { fsr.rmSync(dir, { recursive: true, force: true }); }
});

test('o limite mostrado vem do cgroup, não do manifesto', () => {
  // É a demonstração inteira: o manifesto diz o que se PEDIU, o cgroup diz o que se RECEBEU. Ler o
  // próprio manifesto aqui daria sempre a resposta bonita — inclusive num servidor onde nada foi
  // aplicado, que é justamente o caso que a peça precisa saber mostrar.
  const i = SERVER.indexOf('function limitesDoCgroup()');
  const corpo = SERVER.slice(i, SERVER.indexOf('\n}\n', i));
  assert.match(corpo, /\/proc\/self\/cgroup/);
  assert.match(corpo, /memory\.max/);
  assert.ok(!/vssh-app\.json|resources/.test(corpo),
    'a peça passou a ler o manifesto: ela mostraria o teto pedido mesmo onde nada foi aplicado');
  // "max" é o valor do kernel para "sem teto", e é texto. Confundi-lo com número faria um app sem
  // limite nenhum aparecer como limitadíssimo.
  assert.match(corpo, /!== 'max'/);
});

test('o manifesto do template declara os três, e o `secrets` sem valor', () => {
  const mf = JSON.parse(ler('vssh-app.json'));
  assert.ok(mf.resources?.memoryMax, 'o template parou de declarar limite — não há o que demonstrar');
  assert.deepEqual(mf.secrets?.map((s) => s.name), ['HELLO_SEGREDO']);
  for (const s of mf.secrets) {
    for (const proibido of ['value', 'valor', 'default']) {
      assert.ok(!(proibido in s), `o template traz o VALOR do segredo no manifesto (${proibido})`);
    }
  }
  // `gpu: true`, e a decisão MUDOU depois de rodar num servidor de verdade.
  //
  // O template declara a placa: o benchmark, que é a peça que responde algo, precisa dela para
  // rodar, e a variável vazia do padrão é indistinguível de "não há placa".
  //
  // O padrão continua guardado onde ele é mensurável: em gpu-e-cofre.test.js, contra um manifesto
  // que não declara nada.
  assert.strictEqual(mf.gpu, true,
    'o template parou de pedir GPU: o benchmark não teria placa para medir, e a peça volta a ser ' +
    'uma explicação em vez de um experimento');
});

// ─── O benchmark ──────────────────────────────────────────────────────────────
//
// Descobrir não basta: um inventário não diz se a placa serve para alguma coisa. E o número que
// importa não é "180 fps" — é a RAZÃO entre o mesmo trabalho em CPU e em GPU, porque só ela
// responde "vale a pena usar a placa DESTE servidor?".
//
// Medido EXECUTANDO a função com um `executar` de mentira. Rodar o ffmpeg de verdade aqui
// mediria o ffmpeg; o que se quer medir é a aritmética e, principalmente, o que a função faz
// quando um dos lados falha.

function comBenchmark(execFake, gpuFake, hrtime = process.hrtime) {
  const i = SERVER.indexOf('async function benchmarkGpu');
  assert.ok(i > 0, 'não achei benchmarkGpu — o teste ficou obsoleto');
  const corpo = SERVER.slice(i, SERVER.indexOf('\n}\n', i) + 2);
  // `_porQueVaapiFalhou` e `_oQueAPlacaSabe` são injetados: eles moram fora do recorte, e sem eles
  // o corpo estoura com ReferenceError — que o teste leria como "o benchmark quebrou" em vez de
  // "o recorte não trouxe os vizinhos". `gpu` é o módulo do runtime, de mentira: o que o
  // lançador teria concedido.
  const fn = new Function('require', 'process', 'gpu', '_porQueVaapiFalhou',
    '_oQueAPlacaSabe', 'executar', `${corpo}\nreturn benchmarkGpu;`)(
    require,
    { hrtime, env: {} },
    { concedida: () => gpuFake },
    (s) => (s ? 'diagnóstico de mentira' : null),
    () => ({ tem: false, motivo: 'vainfo de mentira' }),
    async (bin, args) => execFake(bin, args),
  );
  return fn();
}

const COM_PLACA = { dispositivos: [{ acesso: 'ok', renderNode: '/dev/dri/renderD128', video: 'vaapi' }] };
const COM_NVIDIA = { dispositivos: [{ acesso: 'ok', renderNode: '/dev/dri/renderD128',
                                      fabricante: 'NVIDIA', driver: 'nvidia', video: 'nvenc' }] };

test('numa NVIDIA o benchmark codifica por NVENC, sem render node e sem tentar VA-API', async () => {
  // O servidor de verdade: `renderD128` presente numa NVIDIA: `h264_vaapi` falharia ali, com o
  // driver instalado.
  const chamadas = [];
  const r = await comBenchmark((bin, args) => { chamadas.push(args); return ''; }, COM_NVIDIA);
  assert.strictEqual(r.video, 'nvenc');
  assert.ok(r.gpu.ok, 'o lado da GPU não rodou');
  const gpu = chamadas.find((a) => a.includes('h264_nvenc'));
  assert.ok(gpu, 'não codificou por NVENC');
  assert.ok(!gpu.includes('-vaapi_device'), 'NVENC não passa pelo render node');
  assert.ok(!gpu.some((a) => /hwupload/.test(a)), 'hwupload é do VA-API; no NVENC o encoder sobe o quadro');
  assert.ok(!chamadas.some((a) => a.includes('h264_vaapi')), 'tentou VA-API numa NVIDIA');
});

test('placa virtual não chega ao ffmpeg — tentar VA-API nela é o que dizia "driver ausente"', async () => {
  const chamadas = [];
  const r = await comBenchmark((bin, args) => { chamadas.push(args); return ''; },
    { dispositivos: [{ acesso: 'ok', renderNode: '/dev/dri/renderD128',
                       fabricante: 'virtio', driver: 'virtio_gpu', virtual: true, video: null }] });
  assert.strictEqual(r.gpu.ok, false);
  assert.match(r.gpu.erro, /VIRTUAL/);
  assert.ok(!chamadas.some((a) => a.includes('h264_vaapi') || a.includes('h264_nvenc')));
});

/**
 * O benchmark com relógio e processador FALSOS: nada roda, e cada lado é um perfil.
 *
 * `lados[rotulo] = [partida_ms, ms_por_quadro, nucleos]` — o que um ffmpeg daquele lado custaria:
 * um fixo por execução, um por quadro, e quantos núcleos ele ocupa enquanto roda. O relógio é
 * avançado pelo próprio `executar` de mentira, que também devolve a linha do `time` do bash
 * com o processador gasto. O que se mede é a ARITMÉTICA do benchmark, sem placa e sem ffmpeg.
 */
function benchmarkDeMentira(lados, gpuFake = COM_NVIDIA) {
  let parede = 0n;
  const hrtime = { bigint: () => parede };
  return comBenchmark((bin, args) => {
    if (args[0] === '-version') return '';
    const lado = args.some((a) => /nvenc|vaapi/.test(a)) ? 'gpu' : 'cpu';
    const duracao = Number(/duration=([\d.]+)/.exec(args.join(' '))[1]);
    const [partida, porQuadro, nucleos] = lados[lado];
    const ms = partida + porQuadro * duracao * 30;
    parede += BigInt(Math.round(ms * 1e6));
    return `vssh-cpu ${((ms * nucleos) / 1000).toFixed(3)} 0.000\n`;
  }, gpuFake, hrtime);
}

test('a partida é descontada e o fps é o do REGIME', async () => {
  // Medido numa RTX A5500 ao lado de um Ryzen de 16 núcleos: em 300 quadros o NVENC dá 366 fps
  // contra 507 da CPU, e a média esconde que 450 ms são partida (contexto CUDA + sessão de encode),
  // pagos UMA vez por transcode. Descontada a partida, a placa faz 1250 fps em regime.
  const r = await benchmarkDeMentira({ cpu: [30, 2.0, 16], gpu: [450, 0.8, 1] });
  assert.strictEqual(r.rodou, true);
  assert.ok(r.cpu.ok && r.gpu.ok, 'algum dos lados não rodou');
  assert.strictEqual(r.cpu.fps, 500);
  assert.strictEqual(r.gpu.fps, 1250, 'o fps reportado ainda carrega a partida');
  assert.ok(Math.abs(r.gpu.partida - 450) <= 5, `partida veio ${r.gpu.partida}`);
  assert.ok(r.ganho > 2, `esperava a GPU bem mais rápida em regime, veio ${r.ganho}`);
  assert.ok(r.economia > 10, `16 núcleos contra um: a economia de processador sumiu (${r.economia})`);
  assert.match(r.leitura, /mais rápida/);
  assert.ok(!/virtual/.test(r.leitura));
});

test('placa FÍSICA mais lenta em parede mas poupando processador NÃO é chamada de virtual', async () => {
  // Uma placa modesta ao lado de uma CPU enorme: em parede perde, em processador ganha de longe —
  // e é o processador que o desktop de quem está trabalhando está usando. Foi esta frase, solta
  // para qualquer razão baixa, que chamou uma RTX A5500 de "placa virtual".
  const r = await benchmarkDeMentira({ cpu: [30, 2.0, 16], gpu: [450, 3.0, 1] });
  assert.ok(r.ganho < 0.8, `esperava a GPU mais lenta em parede, veio ${r.ganho}`);
  assert.ok(r.economia > 3);
  assert.ok(!/virtual/.test(r.leitura), 'chamou uma placa física de virtual');
  assert.match(r.leitura, /núcleos/);
  assert.match(r.leitura, /menos processador/);
});

test('placa lenta que também não poupa processador não compensa — e é dito sem rótulo', async () => {
  const r = await benchmarkDeMentira({ cpu: [30, 2.0, 4], gpu: [100, 4.0, 4] });
  assert.ok(r.ganho < 0.8);
  assert.match(r.leitura, /não compensa/);
  assert.ok(!/virtual/.test(r.leitura));
});

test('o stderr do ffmpeg é CAPTURADO — sem ele o erro não dá o que procurar', async () => {
  // Com `stdio: 'ignore'` o stderr se perde, `err.stderr` vem nulo e sobra o `err.message` do Node:
  // "Command failed: ffmpeg -hide_banner …", a linha de comando truncada, sem o motivo.
  //
  // Medido EXECUTANDO: um ffmpeg de mentira que falha com stderr e com a mensagem do Node, e o que
  // se confere é qual dos dois chegou ao erro reportado.
  const r = await comBenchmark((bin, args) => {
    if (args[0] === '-version') return '';
    if (args.includes('h264_vaapi')) {
      const e = new Error('Command failed: bash -c … ffmpeg -hide_banner -loglevel error …');
      e.stderr = Buffer.from('[AVHWDeviceContext] Failed to initialise VAAPI connection: -1.\n');
      throw e;
    }
    return '';
  }, COM_PLACA);
  assert.strictEqual(r.gpu.ok, false);
  assert.match(r.gpu.erro, /Failed to initialise VAAPI/, 'o que o ffmpeg disse não chegou ao erro');
  assert.ok(!/Command failed/.test(r.gpu.erro), 'o erro é a linha de comando do Node, que não diz nada');

  // E sem `-hwaccel vaapi`: aquilo acelera DECODE, e a fonte é gerada pelo próprio ffmpeg. Pedi-lo
  // faz o erro falar do decode em vez do encode que se queria medir.
  const chamadas = [];
  await comBenchmark((bin, args) => { chamadas.push(args); return ''; }, COM_PLACA);
  assert.ok(!chamadas.some((a) => a.includes('-hwaccel')),
    'o -hwaccel voltou: ele é para decode, e o erro passa a descrever o caminho errado');
});

test('a falha da GPU é CLASSIFICADA — as causas pedem ações opostas', () => {
  const i = SERVER.indexOf('function _porQueVaapiFalhou');
  const corpo = SERVER.slice(i, SERVER.indexOf('\n}\n', i) + 2);
  const fn = new Function(`${corpo}\nreturn _porQueVaapiFalhou;`)();

  const VIRTUAL = { virtual: true, fabricante: 'virtio', driver: 'virtio-pci' };
  const FISICA  = { virtual: false, fabricante: 'AMD', driver: 'amdgpu' };

  // `vaInitialize: 2` numa virtio: a descoberta sabe que ela é virtual, e nenhum pacote resolve.
  const s = 'Failed to initialise VAAPI connection: 2 (resource allocation failed).';
  assert.match(fn(s, VIRTUAL), /NÃO implementa VA-API/);
  assert.match(fn(s, VIRTUAL), /nenhum pacote resolve/,
    'a resposta deixou esperança onde não há — pior que uma resposta ruim');
  assert.match(fn(s, VIRTUAL), /outra estação/);

  // A MESMA saída numa placa física é outro diagnóstico: aí o pacote É o caminho.
  assert.match(fn(s, FISICA), /driver ausente/);
  assert.ok(!/nenhum pacote resolve/.test(fn(s, FISICA)),
    'mandou desistir numa placa física, onde instalar o driver resolve');

  assert.match(fn("Unknown encoder 'h264_vaapi'", FISICA), /compilado SEM VAAPI/);

  // ⚠ NVIDIA com `vainfo` instalado e a libva respondendo dá "Failed to initialise VAAPI
  // connection: -1" com o driver no lugar. O proprietário da NVIDIA não fala VA-API, e o caminho é
  // outro.
  const NVIDIA = { virtual: false, fabricante: 'NVIDIA', driver: 'nvidia', video: 'nvenc' };
  const d = fn('Failed to initialise VAAPI connection: -1 (unknown libva error).', NVIDIA);
  assert.match(d, /NVENC/);
  assert.ok(!/driver ausente/.test(d), 'mandou procurar driver onde o driver está instalado');
  // E os erros do PRÓPRIO NVENC, que têm nome e não se confundem com os do VA-API.
  assert.match(fn("Unknown encoder 'h264_nvenc'", NVIDIA), /SEM NVENC/);
  assert.match(fn('Cannot load libnvidia-encode.so.1', NVIDIA), /libnvidia-encode/);
  assert.match(fn('Driver does not support the required nvenc API version. Required: 12.0 Found: 11.1', NVIDIA),
    /atualizar o driver/);
  assert.match(fn('No capable devices found', NVIDIA), /NVENC/);
  assert.match(fn('Failed to open /dev/dri/renderD128: Permission denied', FISICA), /grupo `render`/);
  assert.match(fn('No usable encoding entrypoint found for profile', VIRTUAL), /GPU VIRTUAL/);
  assert.strictEqual(fn('', VIRTUAL), null, 'inventou diagnóstico a partir de stderr vazio');
  assert.strictEqual(fn('algo que ninguém previu', VIRTUAL), null,
    'classificou o que não conhece: um diagnóstico errado custa mais que nenhum');
  // Sem dispositivo (o caminho do "não sei"), não pode afirmar que é virtual.
  assert.ok(!/VIRTUAL/.test(fn(s, null) || ''), 'afirmou "virtual" sem ter o dispositivo em mãos');
});

test('um lado que FALHA não vira um número inventado', async () => {
  // Calcular a razão com um lado ausente daria um número com cara de medição. Melhor não ter
  // número: `null` é uma resposta, e a mensagem diz qual lado caiu.
  const r = await comBenchmark((bin, args) => {
    if (args[0] === '-version') return '';
    if (args.includes('h264_vaapi')) { const e = new Error('vaapi falhou'); e.stderr = Buffer.from('no VAAPI'); throw e; }
    return '';
  }, COM_PLACA);
  assert.strictEqual(r.gpu.ok, false);
  assert.strictEqual(r.ganho, null, 'inventou uma razão com um dos lados caído');
  assert.match(r.leitura, /não codificou/);
});

test('sem render node acessível, o benchmark diz isso em vez de medir a CPU duas vezes', async () => {
  const r = await comBenchmark((bin, args) => (args[0] === '-version' ? '' : ''),
    { dispositivos: [{ acesso: 'negado', renderNode: '/dev/dri/renderD128' }] });
  assert.strictEqual(r.gpu.ok, false);
  assert.match(r.gpu.erro, /nenhum render node acessível/);
});

test('sem ffmpeg, não roda — e o motivo aponta o requiredPackages', async () => {
  const r = await comBenchmark(() => { throw new Error('ENOENT'); }, COM_PLACA);
  assert.strictEqual(r.rodou, false);
  assert.match(r.motivo, /requiredPackages/,
    'o motivo não liga a falta do ffmpeg ao mecanismo que deveria tê-la impedido');
});

test('o template DECLARA o ffmpeg — senão o benchmark é uma promessa sem lastro', () => {
  const mf = JSON.parse(ler('vssh-app.json'));
  assert.ok((mf.requiredPackages || []).includes('ffmpeg'),
    'o benchmark usa ffmpeg e o manifesto não o declara: o instalador deixaria passar um servidor ' +
    'onde a peça não funciona');
});

// ─── A seção que o template contribui a Configurações ───────────────────────
//
// `contributes.settings` é o mecanismo que faz um app comum poder ter preferências. O template é
// o exemplo que todo mundo copia — então o que ele ENSINA importa tanto quanto o que ele faz.

test('a contribuição do template executa no escopo de quatro nomes que o shell entrega', () => {
  // Um exemplo que precisasse de um quinto nome documentaria uma API que não existe, e só
  // quebraria na máquina de quem instalou o template — o pior lugar para descobrir.
  const fonte = ler('configuracoes.js');
  const registradas = [];
  const SettingsRegistry = { register: (s) => registradas.push(s) };
  const VsshSettings = { get: () => null, set: () => {} };
  const AppLauncher = { open: () => {} };
  const app = { id: 'hello-world-node', name: 'Hello World (Node)', version: '1.3.0' };

  new Function('SettingsRegistry', 'VsshSettings', 'AppLauncher', 'app', fonte)(
    SettingsRegistry, VsshSettings, AppLauncher, app);

  assert.equal(registradas.length, 1, 'o exemplo deixou de registrar exatamente uma seção');
  const s = registradas[0];
  assert.equal(s.familia, 'apps');
  assert.ok(s.grupos?.[0]?.linhas?.length, 'a seção do exemplo ficou sem linhas');
});

test('a chave do exemplo é derivada do id, e não escrita à mão', () => {
  // Copiar o template e trocar o id é o primeiro passo de todo mundo. Uma chave literal faria o
  // app novo gravar no espaço do hello-world, e os dois se sobrescreveriam sem nada avisar.
  //
  // Medido RODANDO o arquivo duas vezes com ids diferentes, e não procurando a interpolação no
  // texto: uma chave montada de outro jeito — `'appSettings.' + app.id` — continua correta, e a
  // busca pelo literal a reprovava. O que importa é o valor produzido.
  const chavesDe = (id) => {
    const registradas = [];
    new Function('SettingsRegistry', 'VsshSettings', 'AppLauncher', 'app', ler('configuracoes.js'))(
      { register: (s) => registradas.push(s) },
      { get: () => null, set: () => {} },
      { open: () => {} },
      { id, name: 'App de teste', version: '1.0.0' },
    );
    return registradas
      .flatMap((s) => s.grupos ?? [])
      .flatMap((g) => g.linhas ?? [])
      .map((l) => l.chave)
      .filter(Boolean);
  };

  const doA = chavesDe('app-alfa');
  const doB = chavesDe('app-beta');

  assert.ok(doA.length >= 1, 'o exemplo não declara nenhuma linha com `chave` — não há o que medir');
  assert.deepEqual(doB.length, doA.length, 'o número de chaves mudou com o id, o que não faz sentido');

  for (const [i, chave] of doA.entries()) {
    assert.ok(chave.startsWith('appSettings.'),
      `a chave '${chave}' saiu do espaço 'appSettings.', que é o mapa aberto onde um app grava sem `
      + 'precisar de um commit no portal');
    assert.ok(chave.includes('app-alfa'),
      `a chave '${chave}' não carrega o id do app: quem copiar o template grava no espaço alheio`);
    assert.notEqual(chave, doB[i],
      `a chave '${chave}' é a MESMA para dois ids diferentes — dois apps copiados deste template se `
      + 'sobrescreveriam, sem nada avisar');
  }
});

test('o manifesto do template declara a contribuição', () => {
  const m = JSON.parse(ler('vssh-app.json'));
  assert.equal(m.contributes?.settings, 'configuracoes.js',
    'sem a declaração no manifesto o arquivo nunca é carregado, e o exemplo vira código morto');
});
