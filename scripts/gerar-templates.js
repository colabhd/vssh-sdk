'use strict';

// Escreve nos dois templates o que eles têm em comum: a janela, a contribuição a Configurações, a
// ajuda, o ícone e o manifesto. A fonte é `scripts/fonte-dos-templates/`, e o que muda de um runtime
// para o outro é um `@@marcador@@` preenchido pela tabela `VARIANTES`. O backend e os comandos de
// `bin/` são de cada linguagem, escritos à mão no próprio template.
//
//   node scripts/gerar-templates.js            escreve os arquivos
//   node scripts/gerar-templates.js --conferir compara sem escrever, e sai com 1 se algo diverge
//
// A cópia gerada é versionada porque quem começa um app copia a pasta do template inteira. A fonte
// fica fora de `templates/` porque o `publish-apps.yml` publica toda pasta de lá que tem manifesto.

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const FONTE = path.join(__dirname, 'fonte-dos-templates');

const VARIANTES = {
  'hello-vssh-app': {
    id: 'hello-world',
    runtime: 'Python',
    outroRuntime: 'Node',
    interpretador: 'python3',
    entrypoint: 'backend/main.py',
    extensao: 'py',
    exige: 'python',
    versaoMinima: '>=3.11',
    sufixoDoIcone: '',
    cor: 'azul',
    outraCor: 'verde',
    topoClaro: '#9cc4ff',
    topoEscuro: '#4f8cff',
    esquerdaEscura: '#2d5fc4',
    direitaEscura: '#1d3f8a',
  },
  'hello-vssh-app-node': {
    id: 'hello-world-node',
    runtime: 'Node',
    outroRuntime: 'Python',
    interpretador: 'node',
    entrypoint: 'backend/server.js',
    extensao: 'mjs',
    exige: 'node',
    versaoMinima: '>=22.5',
    sufixoDoIcone: ' (Node)',
    cor: 'verde',
    outraCor: 'azul',
    topoClaro: '#a8f0c4',
    topoEscuro: '#4cc985',
    esquerdaEscura: '#2a9a5c',
    direitaEscura: '#196b3f',
  },
};

// Num checkout com `core.autocrlf=true` os dois lados chegam com CRLF, e uma fonte editada ali pode
// misturar os dois finais de linha.
const ler = (arquivo) => fs.readFileSync(arquivo, 'utf8').replace(/\r\n/g, '\n');

/** Os arquivos de uma pasta, com o caminho relativo a ela em `/`. */
function arquivosDe(pasta) {
  if (!fs.existsSync(pasta)) return [];
  return fs.readdirSync(pasta, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(pasta, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort();
}

/** Troca cada `@@marcador@@` pelo valor da variante. Um marcador que ela não tem é erro. */
function preencher(texto, variante, arquivo) {
  return texto.replace(/@@(\w+)@@/g, (_, nome) => {
    if (!Object.hasOwn(variante, nome)) throw new Error(`${arquivo} pede @@${nome}@@, que a tabela VARIANTES não tem`);
    return variante[nome];
  });
}

/** O que cada template deve ter: `Map` do caminho a partir da raiz do repositório ao conteúdo. */
function gerar() {
  const saida = new Map();
  for (const [template, variante] of Object.entries(VARIANTES)) {
    for (const rel of arquivosDe(FONTE)) {
      saida.set(`templates/${template}/${rel}`, preencher(ler(path.join(FONTE, rel)), variante, rel));
    }
  }
  return saida;
}

/**
 * Os arquivos dos templates que divergem da fonte, com o motivo. As pastas que a fonte tem são só
 * dela: um arquivo a mais numa delas existiria em um template e faltaria no outro.
 */
function divergencias() {
  const esperado = gerar();
  const achadas = [];
  for (const [rel, texto] of esperado) {
    const destino = path.join(RAIZ, rel);
    if (!fs.existsSync(destino)) achadas.push({ rel, motivo: 'falta' });
    else if (ler(destino) !== texto) achadas.push({ rel, motivo: 'difere da fonte' });
  }
  const pastas = fs.readdirSync(FONTE, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  for (const template of Object.keys(VARIANTES)) {
    for (const pasta of pastas) {
      for (const nome of arquivosDe(path.join(RAIZ, 'templates', template, pasta))) {
        const rel = `templates/${template}/${pasta}/${nome}`;
        if (!esperado.has(rel)) achadas.push({ rel, motivo: 'não existe na fonte' });
      }
    }
  }
  return achadas;
}

function escrever() {
  for (const [rel, texto] of gerar()) {
    const destino = path.join(RAIZ, rel);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, texto);
  }
}

module.exports = { VARIANTES, divergencias };

if (require.main === module) {
  if (!process.argv.includes('--conferir')) escrever();
  const restam = divergencias();
  for (const { rel, motivo } of restam) console.error(`${rel}: ${motivo}`);
  if (restam.length) process.exitCode = 1;
}
