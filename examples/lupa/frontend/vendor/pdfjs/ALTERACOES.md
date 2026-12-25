# O que muda em relação ao pdf.js 6.3.289

`pdf.worker.min.mjs` leva alterações para um documento grande lido por pedaços. Quem
troca a versão do pdf.js as refaz, e `tests/browser/lupa-pdf-pesado.test.js` fica vermelho sem
elas: ele conta os bytes que a Lupa lê.

O nome das variáveis é o do arquivo minificado desta versão.

## O texto não lê as fotos (`ObjectLoader` e `ChunkedStream.makeSubStream`)

O pdf.js baixa todos os recursos de uma página antes de extrair o texto dela, inclusive as imagens,
que o texto não usa. Num documento escaneado, a camada de texto de uma página custaria a foto
inteira, e uma busca, o arquivo inteiro. Quando as chaves pedidas são as do texto (`vn`), uma imagem
fica de fora:

```js
if(this.keys===vn&&isName(a.dict?.get("Subtype"),"Image"))continue;
```

O dicionário de uma imagem também se abre sem o conteúdo dela. Quem vai desenhar a imagem pede o
conteúdo depois, pelo mesmo `ObjectLoader`:

```js
makeSubStream(e,t,n=null){t&&!isName(n?.get("Subtype"),"Image")?…
```

## Uma página se acha sem ler as irmãs (`getPageDict`)

Para achar uma página, o pdf.js lê uma a uma as que vêm antes dela no mesmo nó da árvore. Num
documento escaneado elas estão longe umas das outras no arquivo, e cada uma é uma ida à estação.
Um nó com tantas páginas quantos filhos só tem folhas, e a página é o filho de mesma posição:

```js
if(c===h.length&&h[e-l]instanceof Ref){const t=h[e-l],n=await(o.get(t)||r.fetchAsync(t));if(n instanceof Dict&&!n.has("Kids")){s.has(t)||s.put(t,1);i.has(t)||i.put(t,e);return[n,t]}}
```
