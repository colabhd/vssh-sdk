'use strict';

// O que o `vssh-app-publish` recusa — medido rodando o validador de verdade.
//
// O bloco de validação do publish é Python embutido num heredoc, e por isso nunca teve teste: a
// suíte é Node. Extraí-lo e executá-lo com o `python3` que o próprio script exige custa vinte
// linhas, e o que ele guarda vale bem mais que isso.
//
// **`requiredPackages` não é um campo como os outros.** O valor dele chega a um gerenciador de
// pacotes rodando no servidor do usuário. Um nome com metacaractere de shell é injeção, e o gate
// de publicação é onde isso se recusa — depois já é tarde, e o portal teria de desconfiar de um
// manifesto que passou por aqui.
//
// Sem `python3` os testes se PULAM, pelo mesmo motivo do runner de navegador: falha por ausência
// de ambiente é ruído. O CI tem python3 (o publish não roda sem ele), e quem desenvolve, se não
// tiver, não fica com a suíte vermelha por isso.

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'vssh-app-publish');
// O contrato do manifesto, gerado pelo sistema em `api/`: é contra ele que o publish valida.
const SCHEMA = path.join(ROOT, 'api', 'vssh-app.schema.json');

// A versão de cada interpretador do runtime publicado, do mesmo canal: o `backend.exige` se confere aqui.
const RUNTIME = path.join(ROOT, 'api', 'runtime.json');

/** O primeiro `python3`/`python` que responde `--version`, ou `null`. */
function acharPython() {
  for (const exe of [process.env.VSSH_TEST_PYTHON, 'python3', 'python'].filter(Boolean)) {
    try {
      const v = execFileSync(exe, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      if (/^Python 3\./.test(v.trim())) return exe;
    } catch { /* próximo */ }
  }
  return null;
}
const PY = acharPython();
const seNaoTem = { skip: PY ? false : 'sem python3 — defina VSSH_TEST_PYTHON para apontar um' };

/**
 * O bloco Python do publish, recortado do heredoc.
 *
 * O recorte é pelos delimitadores REAIS do heredoc, e não por um número de linha: um script que
 * cresce moveria as linhas, e o teste passaria a medir outro pedaço sem nada avisar.
 */
function validador() {
  const src = fs.readFileSync(SCRIPT, 'utf8').replace(/\r/g, '');
  const linhas = src.split('\n');
  const inicio = linhas.findIndex((l) => l.includes("python3 <<'PYEOF'"));
  const fim = linhas.findIndex((l, i) => i > inicio && l === 'PYEOF');
  assert.ok(inicio > 0 && fim > inicio, 'não achei o heredoc do validador no vssh-app-publish');
  return linhas.slice(inicio + 1, fim).join('\n');
}

/**
 * Roda o validador sobre um manifesto e devolve a saída (`ID=…` ou `ERROR=…`). `arquivos` são os
 * do pacote, ao lado do manifesto, para o que o validador confere no disco.
 */
function validar(manifesto, arquivos = {}, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vssh-pub-'));
  try {
    const py = path.join(dir, 'valida.py');
    const mf = path.join(dir, 'vssh-app.json');
    fs.writeFileSync(py, validador());
    fs.writeFileSync(mf, JSON.stringify(manifesto));
    for (const [rel, corpo] of Object.entries(arquivos)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), corpo);
    }
    return execFileSync(PY, [py], {
      encoding: 'utf8',
      env: { ...process.env, VSSH_MANIFEST_PATH: mf, VSSH_SCHEMA_PATH: SCHEMA, VSSH_VERSION_OVERRIDE: '', VSSH_RUNTIME_PATH: RUNTIME, ...env },
    }).trim();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const BASE = { id: 'x', version: '1.0.0', backend: { runtime: 'node', entrypoint: 'b.js' } };

// ── O acento, nas três pontas ───────────────────────────────────────────────
//
// ⚠ Três testes deste arquivo reprovavam no Windows há meses comparando `vers\ufffdo` com a
// palavra certa, e a leitura fácil era "ruído de plataforma, passa no Linux". Não era: o bloco
// Python do publish lia, REESCREVIA e imprimia texto acentuado sem declarar codificação nenhuma,
// e as três herdavam o locale. A do meio é a cara — ela roda em toda publicação do CI.

/** Roda o validador COM `--version`, e devolve o manifesto como ficou no disco. */
function reescreverVersao(manifesto, versao) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vssh-pub-'));
  try {
    const py = path.join(dir, 'valida.py');
    const mf = path.join(dir, 'vssh-app.json');
    fs.writeFileSync(py, validador());
    fs.writeFileSync(mf, JSON.stringify(manifesto), 'utf8');
    const saida = execFileSync(PY, [py], {
      encoding: 'utf8',
      env: { ...process.env, VSSH_MANIFEST_PATH: mf, VSSH_SCHEMA_PATH: SCHEMA,
             VSSH_VERSION_OVERRIDE: versao },
    }).trim();
    return { saida, gravado: JSON.parse(fs.readFileSync(mf, 'utf8')) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('o `--version` reescreve o manifesto SEM corromper o acento', seNaoTem, () => {
  // ⚠ **O caminho que roda em toda publicação**, e o único aqui que estraga algo permanente: o
  // manifesto reescrito é o que vai DENTRO do pacote. Corrompido, o nome e a descrição do app
  // chegam tortos ao repositório — sem erro em lugar nenhum, e sem volta, porque o original já
  // foi sobrescrito.
  const acentuado = {
    ...BASE,
    name: 'Aplicação de Vídeo',
    description: 'Reprodução, transcrição e legendas — inclusive automáticas',
  };
  const { saida, gravado } = reescreverVersao(acentuado, '2.5.0');

  assert.match(saida, /^ID=x$/m, `o validador reprovou: ${saida}`);
  assert.equal(gravado.version, '2.5.0', 'a version não foi reescrita');
  // Byte a byte o que entrou. `ensure_ascii=False` grava os acentos como acentos, então quem
  // escreve o arquivo precisa dizer em que codificação — senão o locale decide, e ele varia.
  assert.equal(gravado.name, acentuado.name);
  assert.equal(gravado.description, acentuado.description);
});

test('as mensagens de erro do validador chegam em UTF-8', seNaoTem, () => {
  // A ponta mais barata de conferir, e a que denunciou as outras duas.
  const saida = validar({ ...BASE, provides: ['llm'] });
  assert.ok(!saida.includes('\ufffd'),
    `a saída veio com byte irrecuperável — o locale decidiu a codificação: ${saida}`);
  assert.match(saida, /versão/, saida);
});

test('um manifesto sadio passa', seNaoTem, () => {
  assert.match(validar(BASE), /^ID=x$/m);
  assert.match(validar({ ...BASE, requiredPackages: ['ffmpeg', 'libreoffice-calc', 'g++'] }), /^ID=x$/m);
});

test('requiredPackages recusa nome com metacaractere de shell', seNaoTem, () => {
  // O caso que motiva a checagem existir: este valor iria para um `apt-get install` no servidor.
  for (const veneno of ['ffmpeg; rm -rf /', 'ffmpeg && curl evil', '$(id)', '../../etc/passwd', 'a b']) {
    const saida = validar({ ...BASE, requiredPackages: [veneno] });
    assert.match(saida, /^ERROR=pacote_invalido:/m, `passou: ${veneno}`);
    // O erro NOMEIA o valor reprovado. "pacote inválido" sozinho manda quem publica conferir a
    // lista inteira à mão.
    assert.ok(saida.includes(veneno), `o erro não diz qual valor foi recusado: ${saida}`);
  }
});

test('requiredPackages aceita o que é nome de pacote Debian de verdade', seNaoTem, () => {
  for (const bom of ['ffmpeg', 'g++', 'libreoffice-calc', 'python3.11', 'lib32z1', 'texlive-latex-extra']) {
    assert.match(validar({ ...BASE, requiredPackages: [bom] }), /^ID=x$/m, `recusou: ${bom}`);
  }
});

test('requiredPackages tem de ser lista', seNaoTem, () => {
  assert.match(validar({ ...BASE, requiredPackages: 'ffmpeg' }), /^ERROR=requiredPackages_nao_e_lista$/m);
  assert.match(validar({ ...BASE, requiredPackages: [42] }), /^ERROR=pacote_invalido:/m);
});

// ─── Uma exigência não é um pacote ────────────────────────────────────────────
//
// O caso real que fez esta sintaxe existir: um motor de impressão declarava `"chromium"` e foi
// RECUSADO num servidor que tinha Chrome e Edge — dois programas que fazem exatamente o que ele
// precisa. O app exige uma FERRAMENTA; o nome do pacote que a entrega muda com a distro e com o
// repositório de onde ela vem. `|` é o idioma do `Depends: a | b` do Debian, e é o único
// metacaractere que este campo admite.

test('requiredPackages aceita ALTERNATIVAS separadas por barra', seNaoTem, () => {
  for (const bom of [
    'chromium | chromium-browser | google-chrome-stable',
    'ffmpeg|libav-tools',                      // sem espaço também
    'a | b',
  ]) {
    assert.match(validar({ ...BASE, requiredPackages: [bom] }), /^ID=x$/m, `recusou: ${bom}`);
  }
});

test('a barra é a ÚNICA exceção — o resto do alfabeto continua fechado', seNaoTem, () => {
  // Admitir um metacaractere num campo cuja defesa inteira é o alfabeto só se paga se a fresta
  // for exatamente do tamanho da sintaxe. `||` é o operador do shell, e ele não passa.
  for (const veneno of ['chromium || rm -rf /', 'a | ; id', '| chromium', 'chromium |', 'a | B']) {
    assert.match(validar({ ...BASE, requiredPackages: [veneno] }), /^ERROR=pacote_invalido:/m,
      `passou: ${veneno}`);
  }
});

test('o erro aponta QUAL alternativa está torta', seNaoTem, () => {
  // Numa exigência com quatro nomes, "pacote inválido" manda conferir os quatro à mão — e três
  // deles estão certos.
  const saida = validar({ ...BASE, requiredPackages: ['chromium | Google-Chrome | edge'] });
  assert.match(saida, /^ERROR=pacote_invalido:/m);
  assert.match(saida, /a alternativa 'Google-Chrome' não é nome de pacote/,
    'o erro não nomeia o pedaço reprovado, só a linha inteira');
});

// ─── `resources`: o mesmo motivo, não a simetria ──────────────────────────────
//
// Cada valor daqui vira um `-p Propriedade=<valor>` numa linha de comando de `systemd-run` rodando
// como o usuário no servidor. É a mesma classe de destino do `requiredPackages`, e por isso o mesmo
// gate — não porque ficaria bonito ter os dois validados.

test('resources aceita o que systemd entende', seNaoTem, () => {
  for (const bom of [
    { memoryMax: '2G' }, { memoryMax: '85%' }, { memoryHigh: '512M' }, { memoryMax: '1073741824' },
    { cpuQuota: '150%' }, { tasksMax: '512' }, { tasksMax: '25%' },
    { memoryMax: 'none', cpuQuota: 'none' },
  ]) {
    assert.match(validar({ ...BASE, resources: bom }), /^ID=x$/m, `recusou: ${JSON.stringify(bom)}`);
  }
});

test('resources recusa o que viraria injeção na linha de comando', seNaoTem, () => {
  for (const veneno of ['1G; rm -rf /', '$(id)', '`id`', '2G && curl evil', '85%; echo', '--property=X']) {
    assert.match(validar({ ...BASE, resources: { memoryMax: veneno } }),
      /^ERROR=resource_invalido:memoryMax=/m, `passou: ${veneno}`);
  }
});

test('resources recusa campo desconhecido, e diz QUAL', seNaoTem, () => {
  // Um `memoryLimit` escrito por engano seria silenciosamente ignorado, e o autor acharia que
  // declarou um teto. Recusar nomeando é a diferença entre um erro de digitação e uma surpresa
  // no servidor de outra pessoa.
  assert.match(validar({ ...BASE, resources: { memoryLimit: '2G' } }),
    /^ERROR=resource_desconhecido:'memoryLimit'$/m);
});

test('resources tem de ser objeto', seNaoTem, () => {
  assert.match(validar({ ...BASE, resources: '2G' }), /^ERROR=resources_nao_e_objeto$/m);
  assert.match(validar({ ...BASE, resources: { memoryMax: 2 } }), /^ERROR=resource_invalido:memoryMax=/m);
});

test('cpuQuota só aceita porcentagem — "2" não é dois núcleos', seNaoTem, () => {
  // O erro que alguém vai cometer: `cpuQuota: "2"` pensando em dois núcleos. O systemd leria como
  // 2%, e o app ficaria absurdamente lento por um motivo que ninguém relacionaria ao manifesto.
  assert.match(validar({ ...BASE, resources: { cpuQuota: '2' } }), /^ERROR=resource_invalido:cpuQuota=/m);
  assert.match(validar({ ...BASE, resources: { cpuQuota: '200%' } }), /^ID=x$/m);
});

// ─── `gpu` e `secrets` ────────────────────────────────────────────────────────

test('gpu é booleano e só booleano', seNaoTem, () => {
  // O servidor trata só `true` como pedido. Um `"true"` em texto rodaria SEM GPU, e o autor
  // procuraria o problema no driver — não no manifesto.
  assert.match(validar({ ...BASE, gpu: true }), /^ID=x$/m);
  assert.match(validar({ ...BASE, gpu: false }), /^ID=x$/m);
  assert.match(validar({ ...BASE, gpu: 'true' }), /^ERROR=gpu_nao_e_booleano:/m);
  assert.match(validar({ ...BASE, gpu: 1 }), /^ERROR=gpu_nao_e_booleano:/m);
});

test('secrets declara nome, e o nome vira export no shell do servidor', seNaoTem, () => {
  assert.match(validar({ ...BASE, secrets: [{ name: 'OPENAI_API_KEY', description: 'chave' }] }), /^ID=x$/m);
  for (const veneno of ['openai_key', 'A B', 'X;rm -rf /', '$(id)', '1KEY', '']) {
    assert.match(validar({ ...BASE, secrets: [{ name: veneno }] }),
      /^ERROR=secret_invalido:/m, `passou: ${veneno}`);
  }
});

test('secrets NÃO pode trazer o valor — é o erro que o campo existe para tornar impossível', seNaoTem, () => {
  // Um valor aqui seria commitado, publicado, e distribuído a todo servidor que instalasse o app.
  for (const campo of ['value', 'valor', 'default']) {
    assert.match(validar({ ...BASE, secrets: [{ name: 'TOKEN', [campo]: 'sk-abc123' }] }),
      /^ERROR=secret_com_valor:/m, `passou com ${campo}`);
  }
});

test('secrets recusa nome repetido', seNaoTem, () => {
  // Dois campos para uma variável só, e o segundo apagando o primeiro sem dizer nada.
  assert.match(validar({ ...BASE, secrets: [{ name: 'TOKEN' }, { name: 'TOKEN' }] }),
    /^ERROR=secret_duplicado:/m);
});

test('secrets tem de ser lista de objetos', seNaoTem, () => {
  assert.match(validar({ ...BASE, secrets: 'TOKEN' }), /^ERROR=secrets_nao_e_lista$/m);
  assert.match(validar({ ...BASE, secrets: ['TOKEN'] }), /^ERROR=secret_nao_e_objeto:/m);
});

test('as recusas que já existiam continuam recusando', seNaoTem, () => {
  // Uma rede nova não pode afrouxar as antigas — é o mesmo arquivo, e um `sys.exit(0)` no lugar
  // errado desligaria as de baixo sem sinal nenhum.
  assert.match(validar({ ...BASE, id: 'Maiuscula' }), /^ERROR=id_invalido$/m);
  assert.match(validar({ ...BASE, version: '' }), /^ERROR=version_ausente$/m);
  assert.match(validar({ ...BASE, backend: { runtime: 'ruby', entrypoint: 'b.rb' } }), /^ERROR=runtime_invalido$/m);
  assert.match(validar({ ...BASE, backend: { runtime: 'node' } }), /^ERROR=entrypoint_ausente$/m);
});

// ─── O campo que ninguém escreveu: o typo ─────────────────────────────────────
//
// Medido antes de consertar, e o resultado foi mais preciso do que a suposição. Os objetos
// que já declaravam `additionalProperties: false` — `resources`, `engine`, `opens`, `secrets[]` —
// recusavam o campo desconhecido. Os que declaravam `true` — a RAIZ, `backend` e `window` — deixavam
// passar limpo, e o campo era descartado em silêncio pelo lado que lê.
//
// A raiz era a pior das três porque é onde moram os campos que MUDAM comportamento: um
// `requiredPackage` sem o `s` publica, instala e não verifica pacote nenhum. E `window` era a mais
// barata de errar: o portal repassa o objeto inteiro, o cliente lê quatro chaves, e `widht: 900`
// deixa a janela no tamanho padrão sem uma linha de log em lugar nenhum.

// ─── `opens.urls`: o campo cujo VALOR vira regra de casamento ────────────────
//
// Ele não se parece com `extensions`, e a diferença é de consequência. Uma extensão errada faz o
// app não aparecer no "Abrir com"; um host errado faz o app **capturar links que não são dele** —
// e o link é o gesto em que a pessoa menos espera ser levada para outro lugar. Por isso a recusa
// mora no gate de publicação, e não só no portal: aqui é onde ainda dá para não publicar.
//
// A recusa que mais importa é a do rótulo único, e ela não é óbvia. `localhost` neste ambiente é o
// loopback DO SERVIDOR — o servidor de desenvolvimento de quem está usando. Um app que o
// reivindicasse passaria a receber todo `http://localhost:3000` de todo mundo.

test('opens.urls aceita o que é host de verdade', seNaoTem, () => {
  for (const bom of [
    'youtube.com', 'youtu.be', 'www.youtube.com', '*.youtube.com',
    'xn--80ak6aa92e.com',                 // IDN em punycode é host como qualquer outro
    'arquivo.gov.br', 'a.b',
  ]) {
    assert.match(validar({ ...BASE, opens: { urls: [bom] } }), /^ID=x$/m, `recusou: ${bom}`);
  }
});

test('opens.urls recusa o que sequestraria mais do que um site', seNaoTem, () => {
  for (const [ruim, porque] of [
    ['*',                'tomaria a internet inteira'],
    ['*.com',            'curinga sobre sufixo público'],
    ['localhost',        'aqui é o loopback DO SERVIDOR'],
    ['intranet',         'rótulo único: nome de rede interna, não site'],
    ['192.168.1.10',     'endereço não é identidade de site'],
    ['*.localhost',      'curinga sobre rótulo único'],
    ['https://youtube.com', 'esquema junto — o campo é só o host'],
    ['youtube.com/watch',   'caminho junto — quem roteia dentro do app é o app'],
    ['youtube.com:443',     'porta junto'],
    ['-youtube.com',        'rótulo não começa com hífen'],
    ['youtube.com.',        'ponto final solto'],
  ]) {
    assert.match(validar({ ...BASE, opens: { urls: [ruim] } }),
      /^ERROR=schema:opens\.urls\[0\]: /m, `passou (${porque}): ${ruim}`);
  }
});

test('opens.urls NÃO é casamento por sufixo', seNaoTem, () => {
  // `'evilyoutube.com'.endsWith('youtube.com')` é `true`, e é assim que se escreve este casamento
  // errado na primeira tentativa. Aqui os dois são hosts distintos e cada um se declara sozinho —
  // o schema não tem como impedir o engano, então ele documenta e o teste registra a intenção.
  const saida = validar({ ...BASE, opens: { urls: ['youtube.com', 'evilyoutube.com'] } });
  assert.match(saida, /^ID=x$/m, 'os dois são hosts válidos e independentes');

  const schema = JSON.parse(fs.readFileSync(SCHEMA, 'utf8'));
  const re = new RegExp(schema.properties.opens.properties.urls.items.pattern);
  assert.ok(re.test('*.youtube.com'), 'o curinga de subdomínio precisa passar');
  assert.ok(!re.test('*.com'), 'curinga sobre sufixo público não pode passar');
});

// `opens.proprios`: o selo de um tipo de arquivo que o app cria é texto branco sobre a cor que o
// app declara, e o portal recusa instalar uma cor em que o branco fica abaixo de 4,5:1. O publish
// faz a mesma conta, para a recusa chegar a quem escolheu a cor. A cor que passa não recebe essa
// recusa; enquanto o `api/` do checkout não traz o campo, ela para no schema, com outro erro.

test('opens.proprios recusa a cor em que o branco do selo não se lê, e diz quanto deu', seNaoTem, () => {
  for (const [cor, deu] of [['#f2c94c', '1.59'], ['#ffffff', '1.00'], ['#8a8a8a', '3.45']]) {
    const saida = validar({ ...BASE, opens: { proprios: [{ extensao: 'prelo', nome: 'Documento', cor }] } });
    assert.match(saida, new RegExp(`^ERROR=proprios_sem_contraste:'prelo'; o branco do selo fica em ${deu.replace('.', '\\.')}:1 sobre ${cor}`, 'm'));
  }
  for (const cor of ['#5b4bc4', '#2a61b1', '#000000', '#757575']) {
    const saida = validar({ ...BASE, opens: { proprios: [{ extensao: 'prelo', nome: 'Documento', cor }] } });
    assert.doesNotMatch(saida, /proprios_sem_contraste/, `recusou ${cor}`);
  }
});

test('a raiz recusa campo desconhecido — era por onde o typo passava', seNaoTem, () => {
  for (const [campo, valor] of [
    ['requiredPackage', ['ffmpeg']],   // o `s` que faltou: publicaria sem verificar pacote nenhum
    ['gpuu', true],
    ['opns', { extensions: ['md'] }],
    ['secret', [{ name: 'TOKEN' }]],
  ]) {
    assert.match(validar({ ...BASE, [campo]: valor }),
      /^ERROR=schema:<raiz>: campo desconhecido: /m, `passou na raiz: ${campo}`);
  }
});

test('backend e window também fecharam', seNaoTem, () => {
  assert.match(
    validar({ ...BASE, backend: { runtime: 'node', entrypoint: 'b.js', healthcheckPat: '/z' } }),
    /^ERROR=schema:backend: campo desconhecido: healthcheckPat/m);
  assert.match(validar({ ...BASE, window: { widht: 900 } }),
    /^ERROR=schema:window: campo desconhecido: widht/m);
});

test('`multiplasJanelas` é booleano, e o typo dele é pego', seNaoTem, () => {
  // ⚠ O campo decide se "Abrir com" cria janela nova ou reaproveita a que existe. Escrito errado
  // ele não vira erro: o app publica, instala, e o comportamento é o padrão — que é exatamente o
  // que quem declarou o campo estava tentando mudar. O `additionalProperties: false` é o que
  // transforma isso em recusa na publicação em vez de mistério na mesa de quem usa.
  assert.doesNotMatch(validar({ ...BASE, window: { multiplasJanelas: true } }), /^ERROR=/m);
  assert.match(validar({ ...BASE, window: { multiplasJanela: true } }),
    /campo desconhecido: multiplasJanela/);
  assert.match(validar({ ...BASE, window: { multiplasJanelas: 'sim' } }),
    /^ERROR=schema:window\.multiplasJanelas/m);
});

test('o erro nomeia o vizinho — inclusive quando o typo é uma transposição', seNaoTem, () => {
  // "campo desconhecido: requiredPackage" está correto e não ajuda: quem publica olha para o
  // manifesto, vê o campo escrito lá, e conclui que o schema é que está velho.
  //
  // A transposição é o caso que obrigou a distância a ser Damerau: `widht` por `width` é o typo
  // mais comum que existe, e a distância de edição simples o cobra como DOIS erros — então
  // justamente o mais provável ficaria sem sugestão.
  for (const [manifesto, sugestao] of [
    [{ ...BASE, requiredPackage: [] },                                          'requiredPackages'],
    [{ ...BASE, gpuu: true },                                                   'gpu'],
    [{ ...BASE, opns: {} },                                                     'opens'],
    [{ ...BASE, window: { widht: 900 } },                                       'width'],
    [{ ...BASE, window: { hieght: 600 } },                                      'height'],
    [{ ...BASE, backend: { runtime: 'node', entrypoint: 'b.js', healthcheckPat: '/' } }, 'healthcheckPath'],
  ]) {
    assert.match(validar(manifesto), new RegExp(`você quis dizer ${sugestao}\\?`),
      `sem sugestão para ${JSON.stringify(manifesto)}`);
  }
});

test('e não inventa um vizinho quando não há', seNaoTem, () => {
  // Uma sugestão errada é pior que nenhuma: manda quem publica renomear o campo para outro que
  // também não é o que ele queria. O teto da distância é proporcional ao tamanho do nome.
  const saida = validar({ ...BASE, zzzTotalmenteOutro: 1 });
  assert.match(saida, /campo desconhecido: zzzTotalmenteOutro/);
  assert.doesNotMatch(saida, /você quis dizer/);
});

test('todo objeto do schema fecha a porta', seNaoTem, () => {
  // A rede que impede o apodrecimento, e é ela que importa mais que os casos acima: fechar as três
  // portas de hoje não impede a quarta de nascer aberta. Um objeto novo sem
  // `additionalProperties: false` reabre o buraco exatamente onde ninguém vai procurar.
  const schema = JSON.parse(fs.readFileSync(SCHEMA, 'utf8'));
  const abertos = [];
  (function anda(no, caminho) {
    if (!no || typeof no !== 'object') return;
    if (no.type === 'object' && no.properties) {
      if (no.additionalProperties !== false) abertos.push(caminho || '<raiz>');
      for (const [k, v] of Object.entries(no.properties)) anda(v, `${caminho}.${k}`.replace(/^\./, ''));
    }
    if (no.items) anda(no.items, `${caminho}[]`);
  })(schema, '');
  assert.deepEqual(abertos, [], `objeto(s) aceitando campo desconhecido: ${abertos.join(', ')}`);
});

/**
 * Os arquivos de um pacote de verdade, relativos à pasta dele, para o validador achar no disco o que
 * o manifesto aponta (o `roda` de um comando). O manifesto fica de fora, porque `validar` o escreve.
 */
function pacoteDe(dir) {
  const arquivos = {};
  (function anda(rel) {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      if (e.name.startsWith('.') || ['node_modules', '__pycache__'].includes(e.name)) continue;
      const r = path.join(rel, e.name);
      if (e.isDirectory()) anda(r);
      else if (e.isFile() && r !== 'vssh-app.json') arquivos[r] = fs.readFileSync(path.join(dir, r));
    }
  })('');
  return arquivos;
}

test('os manifestos que existem de verdade continuam publicáveis', seNaoTem, () => {
  // Apertar um gate é barato de escrever e caro de errar: um campo legítimo esquecido no schema
  // transformaria esta rede em "nenhum app publica". Os templates são o que qualquer pessoa copia
  // para começar, e se eles não passam, ninguém passa. Cada um vai com os arquivos da pasta dele,
  // como vai ao `vssh-app-publish`.
  for (const t of ['hello-vssh-app', 'hello-vssh-app-node']) {
    const dir = path.join(ROOT, 'templates', t);
    const saida = validar(JSON.parse(fs.readFileSync(path.join(dir, 'vssh-app.json'), 'utf8')), pacoteDe(dir));
    assert.match(saida, /^ID=/m, `o template ${t} deixou de publicar: ${saida}`);
  }

  // ⚠ E os de `examples/` também, porque `publish-apps.yml:99` varre `examples/*/` a cada push em
  // main. Um manifesto que o schema recusa aqui vira job vermelho lá — e a mensagem chega no CI, e
  // não no editor de quem escreveu.
  for (const dir of fs.readdirSync(path.join(ROOT, 'examples'))) {
    const mf = path.join(ROOT, 'examples', dir, 'vssh-app.json');
    if (!fs.existsSync(mf)) continue;
    const saida = validar(JSON.parse(fs.readFileSync(mf, 'utf8')), pacoteDe(path.join(ROOT, 'examples', dir)));
    assert.match(saida, /^ID=/m, `o exemplo ${dir} deixou de publicar: ${saida}`);
  }
});

// ─── `provides` e `minShellVersion`: os dois campos de CONTRATO ───────────────
//
// São diferentes de todos os outros do manifesto, e a diferença é quem lê. `requiredPackages`,
// `resources` e `secrets` descrevem o app para o ambiente que vai rodá-lo; estes dois descrevem o
// app para OUTRO app, e para uma versão de shell que ainda não existe. Um contrato entre partes
// que não se conhecem — e por isso o gate de publicação é o único lugar onde alguém revisa.

test('backend.exige recusa o app que nenhuma estação roda, e diz os dois números', seNaoTem, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vssh-rt-'));
  try {
    const env = { VSSH_RUNTIME_PATH: path.join(dir, 'runtime.json') };
    fs.writeFileSync(env.VSSH_RUNTIME_PATH, JSON.stringify({ versao: '1', interpretadores: { node: '26.9.3', python: '3.13.18' } }));
    const com = (backend) => validar({ ...BASE, backend: { ...BASE.backend, ...backend } }, {}, env);

    assert.match(com({ exige: { node: '>=26.9', python: '>=3' } }), /^ID=x$/m);
    assert.match(com({ exige: { node: '>=26.13' } }), /^ERROR=exige_acima_do_runtime: o app exige o Node 26\.13 ou mais novo, e o VSSH-Runtime publicado tem o 26\.9\.3/m);
    assert.match(com({ exige: { node: '^26' } }), /^ERROR=schema:backend\.exige\.node/m);
    assert.match(com({ exige: { node: '>=26' }, interpretador: 'estacao' }), /^ERROR=exige_com_estacao/m);
    // Um checkout sem `api/runtime.json` publica, e diz o que não conferiu.
    env.VSSH_RUNTIME_PATH = path.join(dir, 'nao-existe.json');
    const sem = com({ exige: { node: '>=99' } });
    assert.match(sem, /^WARN=api\/runtime\.json/m);
    assert.match(sem, /^ID=x$/m);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('provides aceita capacidade com versão, e só com versão', seNaoTem, () => {
  assert.match(validar({ ...BASE, provides: ['llm/v1', 'print/v1', 'web-proxy/v12'] }), /^ID=x$/m);
  // A versão é o ponto do campo. Uma capacidade é contrato entre repositórios que não se conhecem;
  // sem versão, mudá-la é quebrar alguém em silêncio — e o erro tem de dizer o que fazer, porque
  // esquecer o `/v1` é o engano óbvio e o conserto é óbvio também.
  const saida = validar({ ...BASE, provides: ['llm'] });
  assert.match(saida, /^ERROR=capacidade_invalida:'llm'/m);
  assert.match(saida, /falta a versão \(ex\.: 'llm\/v1'\)/,
    'o erro não ensina o conserto — e este é o engano que mais vai acontecer');
});

test('provides recusa o que não é nome de capacidade', seNaoTem, () => {
  for (const ruim of ['LLM/v1', 'llm/V1', 'llm/1', '/v1', 'llm/v', 'llm//v1', 'llm v1', '']) {
    assert.match(validar({ ...BASE, provides: [ruim] }),
      /^ERROR=capacidade_invalida:/m, `passou: ${JSON.stringify(ruim)}`);
  }
  assert.match(validar({ ...BASE, provides: 'llm/v1' }), /^ERROR=provides_nao_e_lista$/m);
});

test('provides recusa a mesma capacidade duas vezes', seNaoTem, () => {
  // Não é erro de forma, é erro de sentido — e ele SOME na resolução, que trabalha com conjunto.
  // Recusar aqui é o único lugar onde alguém chega a ver.
  assert.match(validar({ ...BASE, provides: ['llm/v1', 'llm/v1'] }), /^ERROR=capacidade_duplicada:/m);
  // Mas duas VERSÕES da mesma capacidade são legítimas: é como se convive com o v1 enquanto ainda
  // há consumidor dele.
  assert.match(validar({ ...BASE, provides: ['llm/v1', 'llm/v2'] }), /^ID=x$/m);
});

test('a promessa de desempenho é um número, com ou sem fração, e a classe dela é conferida', seNaoTem, () => {
  const com = (medida) => validar({ ...BASE, desempenho: { medidas: { abrir: medida } } });
  const medida = (p95) => ({ nome: 'Abrir', o_que_mede: 'Abrir um arquivo', promessa: { referencia: { p50: 120, p95 } } });
  const primeira = com(medida(250.5));
  assert.doesNotMatch(primeira, /p50|p95/, primeira);
  assert.match(com(medida('250')), /ERROR=schema:.*p95: esperava number, veio str/);
  assert.match(com(medida(-1)), /ERROR=schema:.*p95: -1 < mínimo 0/);
  assert.match(validar({ ...BASE, desempenho: { medidas: { Abrir: medida(1) } } }), /ERROR=schema:.*'Abrir' não casa com/);
});

test('o que o portal recusaria no manifesto já é recusado na publicação', seNaoTem, () => {
  const capacidade = (entrada) => ({ ...BASE, provides: ['x/v1'], capacidades: { 'x/v1': entrada } });
  assert.match(validar(capacidade({ rota: '/api/v1' })), /^ID=x$/m);
  assert.match(validar(capacidade({ rota: '/api/../v1' })), /ERROR=schema:capacidades\.x\/v1\.rota: .*o schema proíbe/);
  assert.match(validar(capacidade({ rota: '/api/v1', rotulo: 'a'.repeat(61) })), /rotulo: tem 61 caracteres, e o máximo é 60/);
  assert.match(validar(capacidade({ rota: '/api/v1', outro: 1 })), /campo desconhecido: outro/);
  assert.match(validar({ ...BASE, id: 'x\n' }), /ERROR=id_invalido/);
  assert.match(validar({ ...BASE, requiredPackages: ['ffmpeg\n'] }), /ERROR=pacote_invalido/);
});

test('um manifesto que não é um objeto JSON é recusado com o motivo', seNaoTem, () => {
  assert.match(validar([]), /ERROR=o manifesto é um objeto JSON/);
  assert.match(validar({ ...BASE, contributes: [] }), /ERROR=contributes_nao_e_objeto/);
  assert.match(validar({ ...BASE, backend: 'b.js' }), /ERROR=backend_nao_e_objeto/);
});

test('minShellVersion aceita a forma que o shell publica, e nomeia o que recusa', seNaoTem, () => {
  for (const boa of ['4', '4.0', '4.0.0', '10.2.13']) {
    assert.match(validar({ ...BASE, minShellVersion: boa }), /^ID=x$/m, `recusou: ${boa}`);
  }
  // Os enganos vêm de outros ecossistemas e passariam como string qualquer, para só falhar no
  // servidor de outra pessoa. O erro nomeia o valor porque é ele que está errado, não o campo.
  for (const ruim of ['v4.0.0', '^4.0', '>=4', '4.0.0-beta', 'latest', '']) {
    const saida = validar({ ...BASE, minShellVersion: ruim });
    assert.match(saida, /^ERROR=minShellVersion_invalida:/m, `passou: ${JSON.stringify(ruim)}`);
    assert.ok(saida.includes(JSON.stringify(ruim).slice(1, -1)) || ruim === '',
      `o erro não diz qual valor foi recusado: ${saida}`);
  }
});

test('minShellVersion não é obrigatória, e esse é o padrão', seNaoTem, () => {
  // Um campo obrigatório transformaria toda API nova em quebra de compatibilidade declarada — a
  // burocracia sem o benefício. Quem declara está dizendo "eu uso uma coisa que não existia antes".
  assert.match(validar(BASE), /^ID=x$/m);
  const schema = JSON.parse(fs.readFileSync(SCHEMA, 'utf8'));
  assert.ok(!(schema.required || []).includes('minShellVersion'),
    'minShellVersion virou obrigatória — todo app publicado passa a declarar contrato que não usa');
  assert.ok(!(schema.required || []).includes('provides'));
});

test('o schema é a fonte da verdade, e conhece o campo novo', seNaoTem, () => {
  // O campo tem DUAS conferências: a explícita no Python (com mensagem própria) e a do schema.
  // Se um dia a explícita sair, o schema ainda recusa — e é isso que este teste garante.
  const schema = JSON.parse(fs.readFileSync(SCHEMA, 'utf8'));
  const campo = schema.properties.requiredPackages;
  assert.equal(campo.type, 'array');
  assert.equal(campo.items.type, 'string');
  const re = new RegExp(campo.items.pattern);
  assert.match('ffmpeg', re);
  assert.doesNotMatch('ffmpeg; rm -rf /', re);
  // O schema e a conferência explícita têm de aceitar a MESMA sintaxe. Divergindo, um manifesto
  // passa num gate e é recusado no outro — e a mensagem vem do gate errado.
  assert.match('chromium | google-chrome-stable', re, 'o schema não conhece alternativas');
  assert.doesNotMatch('chromium || rm -rf /', re);
  assert.doesNotMatch('chromium |', re);
});

// ── contributes.comandos — os comandos do app no terminal ────────────────────

const COMANDO = { nome: 'hora', roda: 'bin/hora.py', descricao: 'Pergunta a hora ao backend.', backend: true };

test('comandos aceita o comando cujo arquivo está no pacote, com e sem menu', seNaoTem, () => {
  const arquivos = { 'bin/hora.py': 'print(1)\n', 'bin/tela.py': 'print(2)\n' };
  assert.match(validar({ ...BASE, contributes: { comandos: [COMANDO,
    { nome: 'hora-tela', roda: 'bin/tela.py', descricao: 'A hora em tela cheia.', menu: { titulo: 'Hora no terminal' } }] } }, arquivos), /^ID=x$/m);
});

test('comandos recusa o prefixo do sistema, o nome repetido e o arquivo que o pacote não tem', seNaoTem, () => {
  const arquivos = { 'bin/hora.py': 'print(1)\n' };
  assert.match(validar({ ...BASE, contributes: { comandos: [{ ...COMANDO, nome: 'vssh-hora' }] } }, arquivos),
    /^ERROR=comando_com_prefixo_do_sistema:'vssh-hora'/m);
  assert.match(validar({ ...BASE, contributes: { comandos: [COMANDO, { ...COMANDO }] } }, arquivos),
    /^ERROR=comando_duplicado:'hora'/m);
  assert.match(validar({ ...BASE, contributes: { comandos: [{ ...COMANDO, roda: 'bin/sumido.py' }] } }, arquivos),
    /^ERROR=comando_sem_arquivo:'hora':'bin\/sumido\.py'/m);
  assert.match(validar({ ...BASE, contributes: { comandos: [{ ...COMANDO, roda: '../fora.py' }] } }, arquivos),
    /^ERROR=comando_sem_arquivo:'hora':'\.\.\/fora\.py'/m);
  // O padrão do nome é do schema, que o validador aplica.
  assert.match(validar({ ...BASE, contributes: { comandos: [{ ...COMANDO, nome: 'Hora' }] } }, arquivos), /^ERROR=/m);
});

// ── contributes.browserExtension — o par app+extensão ───────────────────────

test('browserExtension aceita o id da extensão, com ou sem razão', seNaoTem, () => {
  assert.match(validar({ ...BASE, contributes: { browserExtension: { id: 'vssh-zotero' } } }), /^ID=x$/m);
  assert.match(validar({ ...BASE, contributes: { browserExtension: { id: 'vssh-zotero', razao: 'Capturar referências das páginas.' } } }), /^ID=x$/m);
});

test('browserExtension recusa o que não é id de extensão, e diz o que é', seNaoTem, () => {
  // O engano previsível não é digitar errado: é pôr aqui a URL do bundle ou o nome de exibição,
  // porque os dois estão à mão em quem acabou de publicar a extensão.
  const url = validar({ ...BASE, contributes: { browserExtension: { id: 'https://repo/x/bundle.js' } } });
  assert.match(url, /ERROR=browserExtension_id_invalido/);
  assert.match(url, /catálogo/, 'a mensagem tem de dizer o que o campo é, não só que o pattern falhou');

  assert.match(validar({ ...BASE, contributes: { browserExtension: { id: 'Zotero Connector' } } }),
    /ERROR=browserExtension_id_invalido/);
  assert.match(validar({ ...BASE, contributes: { browserExtension: {} } }),
    /ERROR=browserExtension_id_invalido/);
});

test('browserExtension recusa razão longa demais — ela vai para um diálogo', seNaoTem, () => {
  // ⚠ O validador genérico do publish NÃO implementa maxLength, então sem a conferência explícita
  // isto passaria e só apareceria como uma parede de texto na tela de quem instala.
  const longa = { ...BASE, contributes: { browserExtension: { id: 'x-ext', razao: 'a'.repeat(121) } } };
  assert.match(validar(longa), /ERROR=browserExtension_razao_invalida/);
  assert.match(validar({ ...BASE, contributes: { browserExtension: { id: 'x-ext', razao: 'a'.repeat(120) } } }), /^ID=x$/m);
});

test('o schema conhece browserExtension, e fecha a porta como todo objeto do manifesto', seNaoTem, () => {
  // Mesma garantia do teste de requiredPackages: se a conferência explícita sair um dia, o schema
  // ainda recusa — e os dois têm de aceitar a MESMA sintaxe, senão a mensagem vem do gate errado.
  const schema = JSON.parse(fs.readFileSync(SCHEMA, 'utf8'));
  const campo = schema.properties.contributes.properties.browserExtension;
  assert.ok(campo, 'o schema não conhece contributes.browserExtension');
  assert.equal(campo.additionalProperties, false);
  assert.deepEqual(campo.required, ['id']);
  const re = new RegExp(campo.properties.id.pattern);
  assert.match('vssh-zotero', re);
  assert.doesNotMatch('https://repo/x.js', re);
  assert.doesNotMatch('Zotero Connector', re);
  assert.equal(campo.properties.razao.maxLength, 120);

  // Campo desconhecido dentro dele é recusado, como em todo objeto do manifesto.
  assert.match(validar({ ...BASE, contributes: { browserExtension: { id: 'x-ext', bundleUrl: 'https://x' } } }),
    /ERROR=schema:/, 'bundleUrl aqui seria uma segunda verdade sobre o que o catálogo já sabe');
});

// ── A ajuda do app ──────────────────────────────────────────────────────────
//
// `scripts/compilar-ajuda.mjs` compila a pasta com o compilador que o canal do sistema gera em
// `api/ajuda/`, e é ele que o publish chama. O canal roda este arquivo sobre o `api/` recém-gerado,
// então um compilador novo que recuse o que o CLI manda, ou um `ambiente.json` sem os tópicos que um
// app cita, fica vermelho aqui antes de chegar ao `main` deste repositório.

const { spawnSync } = require('node:child_process');

const CLI = path.join(ROOT, 'scripts', 'compilar-ajuda.mjs');
const AMBIENTE = path.join(ROOT, 'api', 'ajuda', 'ambiente.json');
const semAjuda = {
  skip: !fs.existsSync(AMBIENTE) ? 'sem api/ajuda/ neste checkout: o canal do sistema ainda não a gerou'
    : !process.features.typescript ? `o Node ${process.version} não importa TypeScript (22.18 ou mais novo)` : false,
};

/** Um app com a pasta de ajuda dada (`{ 'comecar.md': '…' }`) e o compilador de verdade sobre ele. */
function compilarAjuda(arquivos, manifesto = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vssh-ajuda-'));
  try {
    fs.writeFileSync(path.join(dir, 'vssh-app.json'), JSON.stringify({
      ...BASE, name: 'Exemplo', contributes: { ajuda: { pasta: 'ajuda', inicio: 'comecar' } }, ...manifesto,
    }));
    fs.mkdirSync(path.join(dir, 'ajuda'));
    for (const [nome, texto] of Object.entries(arquivos)) fs.writeFileSync(path.join(dir, 'ajuda', nome), texto);
    const saida = path.join(dir, 'ajuda.json');
    const r = spawnSync(process.execPath, [CLI, dir, '--saida', saida], { encoding: 'utf8' });
    const linhas = r.stdout.trim().split('\n').filter(Boolean);
    const valores = (chave) => linhas.filter((l) => l.startsWith(`${chave}=`)).map((l) => l.slice(chave.length + 1));
    return { codigo: r.status, stderr: r.stderr, valores, ajuda: fs.existsSync(saida) ? JSON.parse(fs.readFileSync(saida, 'utf8')) : null };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const topico = (corpo, cobre = 'janela') => `---\nid: comecar\ntitulo: Começar\ncobre: [${cobre}]\n---\n\n${corpo}\n`;

test('a ajuda que liga a um tópico do ambiente compila, e o nível sai das superfícies cobertas', semAjuda, () => {
  const [doAmbiente] = JSON.parse(fs.readFileSync(AMBIENTE, 'utf8')).topicos;
  const comSegredo = { secrets: [{ name: 'CHAVE_DA_API', description: 'A chave do serviço.' }] };

  const parcial = compilarAjuda({ 'comecar.md': topico(`Veja {{t:ambiente/${doAmbiente.id}|${doAmbiente.titulo}}}.`) }, comSegredo);
  assert.equal(parcial.codigo, 0, parcial.stderr + parcial.valores('ERRO').join('\n'));
  assert.deepEqual(parcial.valores('NIVEL'), ['1']);
  assert.deepEqual(parcial.valores('SEM_TOPICO'), ['a senha CHAVE_DA_API']);
  assert.equal(parcial.ajuda.inicio, 'comecar');
  assert.equal(parcial.ajuda.versao, '1.0.0');

  const total = compilarAjuda({ 'comecar.md': topico('A janela e a senha.', 'janela, segredo:CHAVE_DA_API') }, comSegredo);
  assert.deepEqual(total.valores('NIVEL'), ['2']);
  assert.deepEqual(total.valores('SEM_TOPICO'), []);
});

test('a ajuda inválida é recusada com o arquivo e a linha, e nada é escrito', semAjuda, () => {
  const r = compilarAjuda({ 'comecar.md': topico('Veja {{t:ambiente/nao-existe|isto}} — e aquilo.') });
  assert.equal(r.codigo, 1);
  assert.equal(r.ajuda, null);
  const erros = r.valores('ERRO');
  assert.ok(erros.some((e) => /^ajuda\/comecar\.md:\d+: .*nao-existe/.test(e)), erros.join('\n'));
  assert.ok(erros.some((e) => /^ajuda\/comecar\.md:\d+: travessão/.test(e)), erros.join('\n'));

  const semInicio = compilarAjuda({ 'outro.md': topico('Texto.').replace('id: comecar', 'id: outro') });
  assert.equal(semInicio.codigo, 1);
  assert.ok(semInicio.valores('ERRO').some((e) => e.includes('contributes.ajuda.inicio')), semInicio.valores('ERRO').join('\n'));
});

test('um manifesto sem contributes.ajuda é nível 0, e o compilador nem é carregado', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vssh-ajuda-'));
  try {
    fs.writeFileSync(path.join(dir, 'vssh-app.json'), JSON.stringify(BASE));
    const r = spawnSync(process.execPath, [CLI, dir], { encoding: 'utf8', env: { ...process.env, VSSH_SDK_API: path.join(dir, 'sem-api') } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), 'NIVEL=0');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('o build de um hiperlink compila a pasta ao lado do manifesto PWA, e o ajuda.json leva as fontes', semAjuda, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vssh-ajuda-hl-'));
  try {
    const manifesto = path.join(dir, 'manifest.webmanifest');
    fs.writeFileSync(manifesto, JSON.stringify({
      name: 'Bases', vssh: { provides: ['bibliography/v1'], contributes: { ajuda: { url: 'ajuda.json', inicio: 'comecar' } } },
    }));
    fs.mkdirSync(path.join(dir, 'ajuda'));
    fs.writeFileSync(path.join(dir, 'ajuda', 'comecar.md'), topico('O Bases guarda as referências.', 'janela, oferece:bibliography/v1'));
    const saida = path.join(dir, 'ajuda.json');
    const r = spawnSync(process.execPath, [CLI, '--hiperlink', manifesto, '--saida', saida], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^NIVEL=2$/m);
    const ajuda = JSON.parse(fs.readFileSync(saida, 'utf8'));
    assert.equal(ajuda.inicio, 'comecar');
    assert.deepEqual(ajuda.fontes.map((f) => f.caminho), ['comecar.md']);

    fs.writeFileSync(manifesto, JSON.stringify({ name: 'Bases', vssh: {} }));
    const sem = spawnSync(process.execPath, [CLI, '--hiperlink', manifesto, '--saida', saida], { encoding: 'utf8' });
    assert.equal(sem.status, 1);
    assert.match(sem.stdout, /ERRO=.*contributes\.ajuda/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
