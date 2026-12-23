"""Os irmãos de pasta, que dão ao Palco o "anterior" e o "próximo".

Sem eles, quem ouve um álbum ou segue uma série volta ao gerenciador de arquivos a cada faixa. Aqui
entra uma lista de nomes e sai a ordem; listar o diretório fica no chamador, que é a parte que
depende do disco.
"""

import re
import unicodedata

#: O que o Palco se propõe a abrir. ⚠ Esta lista e `opens.extensions` no manifesto são a MESMA
#: verdade escrita duas vezes: se divergirem, o ambiente oferece o Palco para um arquivo que ele
#: recusa — e quem clicou vê uma janela abrir e não tocar nada.
EXTENSOES = {
    ".mp4", ".m4v", ".mkv", ".webm", ".avi", ".mov", ".wmv", ".flv", ".ts", ".mpg", ".mpeg", ".ogv",
    ".mp3", ".m4a", ".flac", ".wav", ".ogg", ".opus", ".aac", ".wma", ".mka",
}

_PEDACOS = re.compile(r"(\d+)")


def _sem_acento(texto):
    return "".join(c for c in unicodedata.normalize("NFD", texto) if not unicodedata.combining(c))


def chave_natural(nome):
    """A ordem em que uma pessoa lê os nomes, com `ep2` antes de `ep10`.

    A ordem do byte compara `1` com `2` e põe `ep10` antes de `ep2`, e o "próximo" de uma série pula
    episódios. Acento e caixa não contam, como no gerenciador de arquivos: pelo código do caractere,
    `Água` cairia depois de `Zebra`. O nome inteiro desempata dois que só diferem no acento, e a
    ordem não depende da listagem do disco.
    """
    return ([int(p) if p.isdecimal() else _sem_acento(p).casefold() for p in _PEDACOS.split(nome)],
            nome)


def em_ordem(nomes):
    """Só os que o Palco abre, sem os ocultos, na ordem natural.

    Os ocultos saem porque uma pasta copiada de um Mac traz um `._ep1.mkv` para cada vídeo, com a
    extensão certa e sem vídeo dentro, e o "próximo" pararia numa tela de erro a cada episódio.
    """
    return sorted((n for n in nomes if not n.startswith(".") and extensao_serve(n)),
                  key=chave_natural)


def extensao_serve(nome):
    ponto = nome.rfind(".")
    return ponto > 0 and nome[ponto:].lower() in EXTENSOES


def vizinhanca(nomes, atual):
    """`(lista_em_ordem, indice_do_atual)`.

    O atual entra na lista mesmo quando `em_ordem` o deixaria de fora: o ambiente pode tê-lo mandado
    por MIME ou pelo "Abrir com", e o nome pode ser oculto. Sem ele na lista, o "próximo" partiria de
    lugar nenhum.
    """
    lista = em_ordem(nomes)
    if atual and atual not in lista:
        lista = sorted([*lista, atual], key=chave_natural)
    return lista, (lista.index(atual) if atual in lista else -1)
