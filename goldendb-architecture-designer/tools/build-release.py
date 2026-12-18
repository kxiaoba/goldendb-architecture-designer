"""Build and verify a reproducible, offline GoldenDB delivery ZIP."""
import argparse
from hashlib import sha256
from html.parser import HTMLParser
import os
from pathlib import Path, PurePosixPath
import re
from tempfile import TemporaryDirectory
from urllib.parse import unquote, urlsplit
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'tools/release-files.txt'
HASHES = 'SHA256SUMS.txt'
REFERENCES = re.compile(r'(?:\./)?((?:examples|docs)/[A-Za-z0-9][A-Za-z0-9._/-]+)')


class PageLinks(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.links = set()
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attribute = {'script': 'src', 'img': 'src', 'link': 'href', 'a': 'href'}.get(tag)
        raw = dict(attrs).get(attribute)
        if raw:
            link = urlsplit(raw)
            if not link.scheme and not link.netloc and link.path:
                self.links.add(unquote(link.path))


def contents(root):
    names = MANIFEST.read_text(encoding='utf-8').splitlines()
    if not names or names != sorted(set(names)):
        raise ValueError('Release file manifest must be nonempty, unique and sorted.')
    files = {}
    for name in names:
        rel = PurePosixPath(name)
        if not re.fullmatch(r'[A-Za-z0-9_./-]+', name) or rel.is_absolute() or rel.as_posix() != name or any(
            part.startswith('.') or part in {'__MACOSX', 'tests', 'test-artifacts', 'node_modules'} for part in rel.parts
        ):
            raise ValueError(f'Invalid runtime entry {name!r}')
        source = root / name
        if not source.is_file() or any(p.is_symlink() for p in (source, *source.parents) if p != root and root in p.parents):
            raise ValueError(f'Runtime entry must be a regular in-tree file: {name}')
        files[name] = source.read_bytes()
    for name, raw in files.items():
        if name.endswith('.html'):
            links = PageLinks(raw.decode('utf-8')).links
            for link in links:
                target = (PurePosixPath(name).parent / link).as_posix()
                if target not in files:
                    raise ValueError(f'{name} links to unpackaged file {link!r}')
        if name.endswith(('.js', '.html')):
            for ref in REFERENCES.findall(raw.decode('utf-8')):
                if ref.rstrip('.') not in files:
                    raise ValueError(f'{name} references unpackaged file {ref!r}')
    return files


def build(destination):
    files = contents(ROOT)
    hashes = ''.join(f'{sha256(raw).hexdigest()}  {name}\n' for name, raw in files.items())
    entries = {**files, HASHES: hashes.encode('utf-8')}
    if destination.exists():
        raise FileExistsError(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination.parent) as scratch:
        archive = Path(scratch) / 'release.zip'
        with ZipFile(archive, 'w') as bundle:
            for name, raw in entries.items():
                info = ZipInfo(name)
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                bundle.writestr(info, raw, compress_type=ZIP_DEFLATED, compresslevel=9)
        with ZipFile(archive) as bundle:
            if bundle.testzip() or bundle.namelist() != list(entries) or any(
                sha256(bundle.read(name)).digest() != sha256(raw).digest() for name, raw in entries.items()
            ):
                raise ValueError('Release ZIP failed byte-level verification.')
        os.link(archive, destination)
    print(f'{len(files)} runtime files; SHA-256 {sha256(destination.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination', type=Path)
    build(parser.parse_args().destination.resolve())
