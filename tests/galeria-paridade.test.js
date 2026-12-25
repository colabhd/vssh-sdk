'use strict';

// Os dois templates são o mesmo app, em dois runtimes.
//
// O que eles têm em comum (a janela, a contribuição a Configurações, a ajuda, o ícone e o manifesto)
// sai de uma fonte só, `scripts/fonte-dos-templates/`, pelo `scripts/gerar-templates.js`. O primeiro
// caso confere que as cópias versionadas são as que a fonte gera. Os outros medem o que o gerador
// não alcança: os dois backends, escritos à mão em cada linguagem, atendem as mesmas rotas que a
// galeria comum chama, e o manifesto gerado aponta para arquivos que existem em cada template.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { VARIANTES, divergencias } = require('../scripts/gerar-templates.js');

const TEMPLATES = path.join(__dirname, '..', 'templates');
const NODE = path.join(TEMPLATES, 'hello-vssh-app-node');
const PY = path.join(TEMPLATES, 'hello-vssh-app');

// `\r\n` vira `\n`: um checkout Windows (`core.autocrlf=true`) traz CRLF, e os recortes abaixo
// contam com o final de linha do repositório.
const ler = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

test('os dois templates são o que a fonte comum gera', () => {
  assert.deepEqual(divergencias(), [],
    'edite scripts/fonte-dos-templates/ e rode `node scripts/gerar-templates.js`; '
    + 'uma mudança feita direto em templates/ se perde na próxima geração');
});

test('os dois backends atendem exatamente as mesmas rotas', () => {
  // O frontend é o mesmo arquivo, então uma rota que exista só de um lado vira um botão que
  // responde 404 — e a peça pareceria quebrada NAQUELE servidor, que é a conclusão errada mais
  // cara que uma galeria pode induzir.
  const rotasDe = (fonte) =>
    [...fonte.matchAll(/['"](\/(?:saude|api\/[a-z0-9/-]*))['"]/g)].map((m) => m[1]);

  const node = new Set(rotasDe(ler(path.join(NODE, 'backend', 'server.js'))));
  const py = new Set(rotasDe(ler(path.join(PY, 'backend', 'main.py'))));

  assert.ok(node.size >= 10, `só ${node.size} rotas no backend Node — o teste ficou obsoleto`);
  assert.deepEqual([...py].sort(), [...node].sort(),
    'os backends divergiram: uma rota existe num template e não no outro');
});

test('cada manifesto gerado aponta para o que existe no template dele', () => {
  const ids = Object.keys(VARIANTES).map((template) => {
    const dir = path.join(TEMPLATES, template);
    const m = JSON.parse(ler(path.join(dir, 'vssh-app.json')));
    const { comandos, mcp, settings, ajuda } = m.contributes;
    for (const rel of [m.backend.entrypoint, mcp.roda, settings, ajuda.pasta, m.icone.glifo, ...comandos.map((c) => c.roda)]) {
      assert.ok(fs.existsSync(path.join(dir, rel)), `${template} declara ${rel}, que não está no template`);
    }
    // O comando no Terminal leva o nome do próprio app, para os dois templates instalados na mesma
    // estação não disputarem um nome.
    assert.deepEqual(comandos.map((c) => c.nome), [m.id]);
    return m.id;
  });
  // Os dois podem estar instalados no mesmo servidor, que é como se compara um runtime com o outro.
  assert.equal(new Set(ids).size, ids.length);
});
