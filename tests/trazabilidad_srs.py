"""Comprueba que la auditoría enumera exactamente los requisitos del contrato y sus páginas."""
import argparse
import hashlib
from pathlib import Path
import re
import subprocess


def verificar(pdf: Path, audit: Path, actualizar=False):
    assert hashlib.sha256(pdf.read_bytes()).hexdigest() == 'c30f599154d394378a2183f605beed35587bf42116e3e16347d17a214fc54e8a', 'El documento no es el contrato auditado'
    text = subprocess.check_output(['pdftotext', '-layout', pdf, '-'], text=True)
    pages = [(key, n) for n, page in enumerate(text.split('\f'), 1) for key in re.findall(r'^(RF-\d{3})\. [^\n.]+\. ', page, re.M)]
    rows = re.findall(r'^\| (RF-\d{3}) \| ([^|]+) \|', audit.read_text(), re.M)
    expected = [f'RF-{i:03}' for i in range(1, 63)]
    assert sorted(k for k, _ in pages) == sorted(k for k, _ in rows) == expected, 'RF omitido, duplicado o ajeno'
    if actualizar:
        original = audit.read_text()
        for k, source in rows:
            fixed = re.sub(r'p\. \d+$', f'p. {dict(pages)[k]}', source.strip())
            original = original.replace(f'| {k} | {source} |', f'| {k} | {fixed} |')
        audit.write_text(original)
        return verificar(pdf, audit)
    for k, source in rows:
        assert re.search(rf'\bp\. {dict(pages)[k]}$', source), f'{k}: página física {dict(pages)[k]}, auditoría: {source}'
    print('62/62 encabezados únicos y páginas físicas contrastados. No es una prueba de cumplimiento funcional.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    parser.add_argument('--auditoria', type=Path, default=Path('docs/AUDITORIA-SRS-V1.md'))
    parser.add_argument('--actualizar-paginas', action='store_true')
    args = parser.parse_args()
    verificar(args.pdf, args.auditoria, args.actualizar_paginas)
