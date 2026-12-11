#!/usr/bin/env python3
"""Assemble docs/index.html à partir de docs/src/index.src.html.

Les directives  <!-- @include chemin.html -->  sont remplacées par le contenu
du fichier (chemin relatif à docs/src/), ré-indenté au niveau de la directive.
Usage :  python3 scripts/build-html.py
"""
import pathlib
import re
import sys

SRC = pathlib.Path(__file__).resolve().parent.parent / 'docs' / 'src'
OUT = SRC.parent / 'index.html'
DIRECTIVE = re.compile(r'^(?P<indent>[ \t]*)<!-- @include (?P<path>[\w./-]+) -->\s*$')


def render(path: pathlib.Path, seen: tuple = ()) -> list:
    if path in seen:
        sys.exit(f'Inclusion circulaire : {path}')
    lines = []
    for line in path.read_text(encoding='utf-8').splitlines():
        m = DIRECTIVE.match(line)
        if not m:
            lines.append(line)
            continue
        target = (SRC / m['path']).resolve()
        if SRC not in target.parents or not target.is_file():
            sys.exit(f'Partiel introuvable : {m["path"]}')
        lines += [(m['indent'] + l) if l else l for l in render(target, seen + (path,))]
    return lines


OUT.write_text('\n'.join(render(SRC / 'index.src.html')) + '\n', encoding='utf-8')
print(f'OK : {OUT.relative_to(OUT.parent.parent)}')
