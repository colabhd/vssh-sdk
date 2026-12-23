# Listas e navegação

As peças com que um app organiza o que mostra: a lista, a lista longa e a árvore, a tabela, o par
chave e valor, a barra de ferramentas, a gaveta de navegação, as seções, a busca, o detalhe, o
bloco de código e o tooltip. Todas em `tuff.css`; a lista longa, a árvore, a gaveta, o botão de
copiar do bloco de código e o tooltip precisam também de `tuff.js`.

## Lista

`.tuff-lista` é uma coluna que rola; cada `.tuff-item` é uma linha, com `role="option"` e
`aria-selected` quando a lista é uma escolha. A seleção usa `--ds-sel`, o mesmo realce do
gerenciador de arquivos do ambiente: um destaque próprio aqui faria a lista de um app se comportar
diferente da lista ao lado, no mesmo desktop. Um nome comprido trunca com reticências em vez de
quebrar a linha.

```html vivo
<div class="tuff-lista" role="listbox" aria-label="Arquivos">
  <div class="tuff-item" role="option" aria-selected="false"><svg class="tuff-ico tuff-ico--sm"><use href="#ico-file"></use></svg>relatorio-2026.pdf</div>
  <div class="tuff-item" role="option" aria-selected="true"><svg class="tuff-ico tuff-ico--sm"><use href="#ico-file"></use></svg>medicoes.parquet</div>
  <div class="tuff-item" role="option" aria-selected="false"><svg class="tuff-ico tuff-ico--sm"><use href="#ico-file"></use></svg>notas.md</div>
  <div class="tuff-item" role="option" aria-selected="false"><svg class="tuff-ico tuff-ico--sm"><use href="#ico-file"></use></svg>um-nome-bem-comprido-que-nao-cabe-na-coluna-e-por-isso-trunca.tar.gz</div>
</div>
```

`.tuff-item` é linha de lista. Um rótulo solto ao lado de um ícone, fora de uma lista, é um
`span` comum; usar a linha para isso ensinaria o contrário.

## A lista longa e a árvore

Uma lista de milhares de linhas não cabe no DOM de um aparelho fraco: criar dez mil elementos custa
segundos, e cada rolagem refaria o layout de todos. `TuffLista`, de `tuff.js`, desenha só as linhas
à vista e uma margem, e reaproveita os nós quando a pessoa rola.

```js
const lista = TuffLista.ligar(document.querySelector('#resultados'), {
  desenhar(el, item) { el.textContent = item.titulo; },
});
lista.definir(resultados);   // troca os itens; com { manter: false }, volta ao topo
lista.mostrar(42);           // rola até a linha 42 aparecer, sem mexer se ela já aparece
```

O recipiente é quem rola: um `.tuff-lista` com altura, que a peça marca com `.tuff-lista--virtual`.
As linhas têm a altura de `--tuff-lista-linha`, que vale o alvo do ponteiro (`--ds-alvo`): 26px
sob o mouse e 44px sob o dedo. Cada linha é um `.tuff-item` com `role="listitem"`, ou o nó que
`criar()` devolver, e leva `aria-setsize` e `aria-posinset`, porque o leitor de tela não vê as
linhas que estão fora do DOM e contaria só as desenhadas. A peça escuta a rolagem e o tamanho do
recipiente, e parada não faz trabalho nenhum.

`TuffArvore` põe pastas e itens sobre a lista longa. Abrir uma pasta com três mil itens refaz o
vetor das linhas à vista, e não cria três mil elementos. Um nó com `filhos`, mesmo vazio, é uma
pasta.

```js
const arvore = TuffArvore.ligar(document.querySelector('#notas'), {
  rotulo: 'Notas',
  abertas: ['Projetos'],
  aoAtivar(no, { novaAba }) { abrir(no.id, novaAba); },
  aoMenu(no, x, y) { /* o menu do ambiente, pela ponte; `no` é null no vazio da árvore */ },
  aoAlternar(abertas) { guardar([...abertas]); },
});
arvore.definir([
  { id: 'Projetos', nome: 'Projetos', filhos: [{ id: 'Projetos/tese.md', nome: 'tese.md' }] },
  { id: 'leia-me.md', nome: 'leia-me.md' },
]);
arvore.revelar('Projetos/tese.md');   // marca o item aberto, abrindo as pastas acima dele
```

A árvore é uma parada só de Tab. A linha do foco é a `aria-activedescendant` da árvore: as setas
andam, abrem e fecham, Home e End vão às pontas, Enter ativa, e uma letra salta para o próximo nome
que começa com ela. O menu de contexto vem do clique direito, da tecla de menu e de Shift+F10, e
as linhas ficam arrastáveis quando `aoArrastar(evento, no)` existe.

| classe ou atributo | papel |
|---|---|
| `.tuff-arvore` | a árvore, com `role="tree"` e o `aria-label` do `rotulo` |
| `.tuff-arvore-linha` | a linha: `treeitem`, com `aria-level`, a posição contada entre os irmãos e `aria-selected` no item que `revelar` marcou |
| `aria-expanded` | só nas pastas; a `.tuff-arvore-seta` gira com ele e some num item que não é pasta |
| `.tuff-arvore-recuo` | o recuo, `--tuff-arvore-nivel` vezes o degrau `--ds-gap-lg` |
| `.tuff-item--foco` | a linha do foco do teclado, com o contorno só quando o foco chegou pelo teclado |

## Tabela

Uma lista com mais de um atributo por item. Numa `<table class="tuff-tabela">`, a célula do
cabeçalho é `.tuff-tabela-th`, a linha é `.tuff-tabela-linha`, e a coluna de número leva
`.tuff-tabela-num`, que alinha à direita com algarismos de mesma largura.

Uma linha pode nomear um grupo de linhas. Cada grupo é um `<tbody>` que começa por
`.tuff-tabela-grupo`, com o nome num `<th scope="rowgroup">`: é isso que liga o nome às linhas dele
para um leitor de tela.

```html vivo
<table class="tuff-tabela">
  <thead>
    <tr><th class="tuff-tabela-th">Componente</th><th class="tuff-tabela-th">Versão</th><th class="tuff-tabela-th tuff-tabela-num">Estações atrás</th></tr>
  </thead>
  <tbody>
    <tr class="tuff-tabela-grupo"><th colspan="3" scope="rowgroup">Instalados pelo portal</th></tr>
    <tr class="tuff-tabela-linha"><td>Agente do sistema</td><td>1.0.0</td><td class="tuff-tabela-num">0</td></tr>
    <tr class="tuff-tabela-linha"><td>Terminal</td><td>1.4.2</td><td class="tuff-tabela-num">1</td></tr>
  </tbody>
  <tbody>
    <tr class="tuff-tabela-grupo"><th colspan="3" scope="rowgroup">Buscados no repositório pela estação</th></tr>
    <tr class="tuff-tabela-linha"><td>vssh-app-run</td><td>1.1.0</td><td class="tuff-tabela-num">0</td></tr>
  </tbody>
</table>
```

A coluna que se ordena, a forma em grade (uma lista de `div` com as mesmas classes, que mede a
própria largura) e as colunas de largura arrastável pedem o `TuffTabela`, de `tuff.js`. O
comentário da peça em `tuff.css` descreve as três.

## Chave e valor

O par de leitura, com a hierarquia obrigatória: a chave em `--ds-text-dim`, o valor em
`--ds-text`. A coluna do valor é monoespaçada com `--mono` quando o conteúdo é dado (caminho, id,
hash): texto proporcional embaralha a leitura de coisa que se compara olhando.

```html vivo
<dl class="tuff-kv tuff-kv--mono">
  <dt>caminho</dt><dd>/home/pesquisador/dados</dd>
  <dt>socket</dt><dd>/run/user/1000/vssh-app.sock</dd>
  <dt>versão</dt><dd>5.0.12</dd>
</dl>
```

## Barra de ferramentas

Uma fileira com divisa embaixo: blocos que mudam juntos, separados por linha. Dentro dela o botão
de ícone perde a moldura, e `.tuff-barra-espaco` empurra o que vem depois para a direita.

```html vivo
<div class="tuff-barra">
  <button class="tuff-btn tuff-btn--icone" aria-label="Voltar"><svg class="tuff-ico"><use href="#ico-arrow-left"></use></svg></button>
  <button class="tuff-btn tuff-btn--icone" aria-label="Recarregar"><svg class="tuff-ico"><use href="#ico-refresh"></use></svg></button>
  <span class="tuff-sec-desc">4 itens</span>
  <span class="tuff-barra-espaco"></span>
  <button class="tuff-btn">novo</button>
</div>
```

A variante `--fixa` prende a barra no topo enquanto o conteúdo rola por baixo, com fundo opaco: sob
uma barra translúcida passa texto rolando. Ela só encosta nas bordas se o contêiner de rolagem não
tiver padding, e é por isso que o corpo da gaveta, abaixo, não tem.

## A gaveta de navegação

Lateral com as seções, mais o corpo. Um app de lista e detalhe, com um painel ao lado do conteúdo,
usa [a moldura](moldura.md), que leva a mesma lateral e a transforma em gaveta na tela estreita. Ela é a lateral da janela de Configurações do ambiente, com a
mesma medida (208px) e o mesmo realce do item ativo, e é o que faz a lateral de um app parecer a
lateral do ambiente. A lateral é persistente: é ela que responde "onde eu estou". Um menu que fecha
depois de escolher devolve a pessoa para uma tela sem pista de onde ela está.

```html vivo
<div class="tuff-gaveta" style="height:260px">
  <div class="tuff-gaveta-veu"></div>
  <nav class="tuff-gaveta-lateral" aria-label="Seções">
    <div class="tuff-gaveta-cap">Biblioteca</div>
    <button class="tuff-gaveta-item tuff-gaveta-item--ativo" data-alvo="ex-fotos"><svg class="tuff-ico"><use href="#ico-image"></use></svg><span>Fotos</span></button>
    <button class="tuff-gaveta-item" data-alvo="ex-videos"><svg class="tuff-ico"><use href="#ico-video"></use></svg><span>Vídeos</span></button>
    <div class="tuff-gaveta-cap">App</div>
    <button class="tuff-gaveta-item" data-alvo="ex-config"><svg class="tuff-ico"><use href="#ico-settings"></use></svg><span>Configurações</span></button>
  </nav>
  <div class="tuff-gaveta-corpo">
    <div class="tuff-barra tuff-barra--fixa">
      <button class="tuff-btn tuff-btn--icone tuff-gaveta-abrir" data-tuff-gaveta-abrir aria-label="Seções"><svg class="tuff-ico"><use href="#ico-menu"></use></svg></button>
      <strong>Fotos</strong>
    </div>
    <div class="tuff-gaveta-conteudo">
      <section id="ex-fotos"><div class="tuff-sec-desc">O corpo rola; a lateral fica parada.</div></section>
    </div>
  </div>
</div>
```

O que cada parte faz:

| classe | papel |
|---|---|
| `.tuff-gaveta` | a raiz: um flex, e um contêiner (`container-type: inline-size`) |
| `.tuff-gaveta-lateral` | a coluna de 208px com as seções; `.tuff-gaveta-cap` é a legenda de família, `.tuff-gaveta-item` cada entrada, `--ativo` a corrente |
| `.tuff-gaveta-corpo` | o que rola, sem padding, para uma barra fixa poder encostar nas bordas |
| `.tuff-gaveta-conteudo` | o respiro do conteúdo, separado do contêiner de rolagem |
| `.tuff-gaveta-veu` | o véu que cobre o corpo quando a gaveta abre estreita |
| `.tuff-gaveta-abrir` | o botão que abre; some quando a lateral é persistente, porque um controle que não faz nada ensina a não confiar em controle nenhum |

Estreita (o contêiner com menos de 640px), a lateral vira gaveta: `position: absolute`, nunca
`fixed`, porque um app é um `iframe` dentro de uma janela do ambiente, e com `absolute` ela
pertence ao contêiner. O ponto de virada é `@container`, e não `@media`: o que decide é a largura
do contêiner, e um app pode ter a gaveta dentro de um painel de 400px numa tela de 4K. Fechada, a
lateral fica `visibility: hidden` e sai da ordem de tabulação, para quem navega por teclado não
cair dentro de um menu que não está na tela.

O comportamento vem de `tuff.js`:

```js
const gaveta = TuffGaveta.ligar(document.querySelector('.tuff-gaveta'));
// gaveta.abrir(), gaveta.fechar(), gaveta.destruir()
```

`ligar` faz o que CSS não faz: devolve o foco para quem abriu, fecha no Esc e no véu, marca o item
da seção visível enquanto a página rola (cada item aponta a seção pelo `data-alvo`), e fecha a
gaveta depois de um clique só quando ela está em modo gaveta; persistente, ela responde "onde eu
estou", e fechá-la apagaria a resposta no momento em que a pessoa acabou de perguntar.

## Seções

As seções de uma página, cada uma com o próprio endereço. São links numa tira sobre um fio, e
andam pelo Tab como todo link. A atual é a que leva `aria-current="page"`, e é o atributo que
pinta: o olho e o leitor de tela leem o mesmo fato. Quando não cabem, a tira rola de lado.

Para documentos abertos, com fechar e reordenar, a peça é a tira de abas (`.tuff-abas`). Para
trocar um modo sem mudar de endereço, é o controle segmentado.

```html vivo
<nav class="tuff-secoes" aria-label="Seções da estação">
  <a class="tuff-secao" href="#seções" aria-current="page">Quem abre</a>
  <a class="tuff-secao" href="#seções">Componentes do sistema</a>
  <a class="tuff-secao" href="#seções">Apps</a>
  <a class="tuff-secao" href="#seções">Conexão e rede</a>
</nav>
```

## Busca

Um `input type="search"` com a lupa embutida. A cruz nativa do WebKit sai: ela é branca, quadrada
e não tem nada a ver com o resto.

```html vivo
<input class="tuff-busca" type="search" placeholder="filtrar…" aria-label="Filtrar">
```

## Detalhe

Um `details` nativo: abre sem JavaScript, é encontrável pelo Ctrl+F do navegador e já anuncia o
estado a um leitor de tela. A seta padrão sai e volta como pseudo-elemento, para girar.

```html vivo
<details class="tuff-detalhe">
  <summary>Por que o app não vê meus arquivos</summary>
  <div class="tuff-detalhe-corpo">
    O backend roda como você no servidor, com acesso POSIX. O seletor existe para você dizer qual
    pasta, e a permissão já havia.
  </div>
</details>
<details class="tuff-detalhe" open>
  <summary>Aberto de início</summary>
  <div class="tuff-detalhe-corpo">Com o atributo <code>open</code> no <code>details</code>.</div>
</details>
```

## Bloco de código

Um comando ou um trecho que a pessoa copia para outro lugar: o texto em mono num poço da cor da
página, e um cabeçalho opcional com o nome do bloco e as ações. O texto quebra onde for preciso
para caber na largura, porque um comando com um token de quarenta letras não tem espaço onde
quebrar.

```html vivo
<div class="tuff-codigo">
  <div class="tuff-codigo-cab">
    <span class="tuff-codigo-titulo">Comando</span>
  </div>
  <pre class="tuff-codigo-corpo">VSSH_URL="https://vssh.exemplo.org" \
VSSH_SERVER_TOKEN="vssh_reg_5f1c0a9e7b3d4c2f8a6e1d0b9c7f3a2e" \
curl -fsSL https://vssh.exemplo.org/infra/vssh-provision.sh | bash -s -- --target here</pre>
</div>
```

O botão `.tuff-codigo-copiar`, nas ações do cabeçalho, copia o texto do corpo sem código do app:
quem escuta o clique é o `tuff.js`. O rótulo dele vira o de `data-copiado` por um instante, ou o
de `data-falhou` quando o navegador recusa a cópia.

```html
<div class="tuff-codigo">
  <div class="tuff-codigo-cab">
    <span class="tuff-codigo-titulo">Comando</span>
    <div class="tuff-codigo-acoes">
      <button class="tuff-btn tuff-codigo-copiar" type="button" data-copiado="Copiado" data-falhou="Não copiou">Copiar</button>
    </div>
  </div>
  <pre class="tuff-codigo-corpo">…</pre>
</div>
```

O bloco também dispara um evento com o resultado da cópia. Um botão com um ícone dentro não troca
o rótulo, e é pelo evento que o app responde.

```js
bloco.addEventListener('tuff-copiou', (e) => {
  // e.detail.ok diz se o texto chegou à área de transferência.
});
```

Um bloco alto rola dentro de `--tuff-codigo-altura`, e aí o corpo leva `tabindex="0"`, para o
teclado alcançar o que rola.

```html vivo
<div class="tuff-codigo">
  <pre class="tuff-codigo-corpo" tabindex="0" style="--tuff-codigo-altura: 84px" aria-label="Saída do comando">instalando python3… feito
instalando ffmpeg… feito
instalando texlive… feito
instalando pandoc… feito
instalando typst… feito
registrando a estação… feito</pre>
</div>
```

## Tooltip

O `title` nativo é desenhado pelo sistema: no Windows, uma caixinha clara com fonte do sistema, no
meio de uma janela escura. O do Tuff é o mesmo do shell. O texto vem de `data-tuff-dica`, e o
`tuff.js` o desenha numa caixa só por documento, acima de lista que rola, de diálogo e de tela
cheia. Ele aparece com o ponteiro parado por meio segundo, na hora no vizinho seguinte, e também
pelo Tab.

```html vivo
<span class="tuff-tag" data-tuff-dica="declarado em requiredPackages" tabindex="0">python3-pip</span>
<button class="tuff-btn tuff-btn--icone" data-tuff-dica="Recarregar a lista" aria-label="Recarregar"><svg class="tuff-ico"><use href="#ico-refresh"></use></svg></button>
```

| Atributo | O que faz |
|---|---|
| `data-tuff-dica` | o nome. Um atalho entre parênteses no fim, `Atualizar (F5)`, vai para a direita |
| `data-tuff-dica-atalho` | o atalho, quando ele é dado à parte |
| `data-tuff-dica-mais` | a segunda linha, como o motivo de um botão desligado |
| `data-tuff-dica-lado` | `acima`, `abaixo`, `esquerda` ou `direita`, no elemento ou num ancestral. O padrão é `abaixo`, e a caixa troca de lado quando não cabe |

Um texto igual ao que o elemento já mostra inteiro não abre a dica. Numa lista, ponha o nome completo
em cada linha: só as cortadas a mostram.

Um app que já escreve `title` chama `TuffDica.titulos()` uma vez, depois do `tuff.js`, e todos eles
passam a aparecer no tooltip do Tuff. Pelo código, `TuffDica.ligar(el, texto)` dá uma descrição a um
elemento e a repete em `aria-description`, e `TuffDica.mostrar(el, texto)` e `TuffDica.esconder()`
servem a quem decide a hora.

O elemento precisa de um rótulo acessível próprio (`aria-label`, ou texto visível): o tooltip não é
anunciado por leitor de tela, e usá-lo como única fonte da informação a esconderia de quem mais
precisa dela. Um documento que carrega só o `tuff.css` fica com uma versão simples, sem os outros
atributos, que a borda de uma lista que rola corta.
