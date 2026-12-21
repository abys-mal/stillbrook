"""Rebuild the shipped software notices from the locked Windows and browser graphs."""

import argparse
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import tomllib
from urllib.request import urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
TARGET = 'x86_64-pc-windows-msvc'
CARGO_MANIFEST = 'src-tauri/Cargo.toml'
BROWSER = (
    '@lucide/svelte', '@tauri-apps/api', 'clsx', 'idb', 'opencc-js', 'pdfjs-dist', 'svelte',
    'workbox-core', 'workbox-precaching', 'workbox-routing', 'workbox-strategies', 'workbox-window',
)
NOTICE_NAME = re.compile(r'^(?:LICEN[CS]E|UNLICENSE|COPYING|COPYRIGHT|NOTICE|THIRD[-_ ]PARTY)(?:[._ -].*)?$', re.I)
MPL_ARCHIVE = 'https://static.crates.io/crates/{name}/{name}-{version}.crate'


class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.text = []

    def handle_data(self, data):
        self.text.append(data)

    def handle_endtag(self, tag):
        if tag in ('li', 'tr', 'p', 'h1', 'h2', 'h3', 'h4', 'pre'):
            self.text.append('\n')


def command(*args):
    return subprocess.check_output(args, cwd=ROOT, encoding='utf-8').strip()


def documents(folder):
    return [path for path in sorted(folder.iterdir()) if path.is_file() and NOTICE_NAME.fullmatch(path.name)]


def windows():
    args = ['--locked', '--offline', '--manifest-path', CARGO_MANIFEST]
    metadata = json.loads(command('cargo', 'metadata', *args, '--format-version', '1', '--filter-platform', TARGET))
    tree = command('cargo', 'tree', *args, '--target', TARGET, '--edges', 'normal', '--prefix', 'none', '--format', '{p}')
    selected = set(re.findall(r'^([^\s]+) v([^\s]+)', tree, re.M))
    packages = [package for package in metadata['packages']
                if package['source'] and (package['name'], package['version']) in selected]
    assert len(packages) == len(selected) - 1, 'A native dependency identity could not be resolved'
    return sorted(packages, key=lambda package: (package['name'], package['version']))


def read_text(file):
    value = file.read_text(encoding='utf-8-sig')
    if file.suffix == '.html':
        parser = Text()
        parser.feed(value)
        value = ''.join(parser.text)
    return '\n'.join(line.rstrip() for line in value.strip().splitlines())


UPSTREAM = {
    "alloc-stdlib.txt": [
        "https://raw.githubusercontent.com/dropbox/rust-alloc-no-stdlib/0a81fd6928ea3b33c8cd484aa4575d50ffb98012/LICENSE",
        "c0c56f26d9c051cac4d200c34c84e7ae9aaa853e01a982a1df08b09931e518ae"
    ],
    "webview2-com.txt": [
        "https://raw.githubusercontent.com/wravery/webview2-rs/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE",
        "0dcf41516e608bbcb6cdc5229feb7b86fe4a643b85e7df251133c93408fdac73"
    ],
    "webview2-com-macros.txt": [
        "https://raw.githubusercontent.com/wravery/webview2-rs/dffa41a8a46d3f5565eefbff2de57d38d399f158/LICENSE",
        "0dcf41516e608bbcb6cdc5229feb7b86fe4a643b85e7df251133c93408fdac73"
    ],
    "nsis-tauri-MIT.txt": [
        "https://raw.githubusercontent.com/tauri-apps/nsis-tauri-utils/nsis_tauri_utils-v0.5.3/LICENSE_MIT",
        "1c1020fa10a6bf318717e82c911bcc54ebdfb9bb280460ae332bcb2f82f57fbe"
    ],
    "nsis-tauri-Apache.txt": [
        "https://raw.githubusercontent.com/tauri-apps/nsis-tauri-utils/nsis_tauri_utils-v0.5.3/LICENSE_APACHE-2.0",
        "0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594"
    ]
}


def upstream_files(fetch):
    folder = ROOT / '.cache' / 'software-notices'
    for name, (url, checksum) in UPSTREAM.items():
        path = folder / name
        if not path.exists() and fetch:
            with urlopen(url, timeout=30) as response:
                data = response.read(96_001)
            assert sha256(data).hexdigest() == checksum, name
            folder.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        assert sha256(path.read_bytes()).hexdigest() == checksum, name
    return folder


def webview2_sdk(cache, fetch, crate):
    version = '1.0.3800.47'
    name = f'microsoft.web.webview2.{version}.nupkg'
    url = f'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/{version}/{name}'
    checksum = '56c9f26bdd07916a2d1949fb58a5c7e434dfa1173577dca879206050c4e718db'
    package = cache / name
    if not package.exists() and fetch:
        with urlopen(url, timeout=30) as response:
            data = response.read(32_000_001)
        assert sha256(data).hexdigest() == checksum, name
        cache.mkdir(parents=True, exist_ok=True)
        package.write_bytes(data)
    assert sha256(package.read_bytes()).hexdigest() == checksum, name
    keys = ('LICENSE.txt', 'NOTICE.txt')
    folder = cache / 'webview2-sdk'
    folder.mkdir(exist_ok=True)
    with ZipFile(package) as sdk:
        loader = crate / 'x64' / 'WebView2LoaderStatic.lib'
        assert loader.read_bytes() == sdk.read('build/native/x64/WebView2LoaderStatic.lib'), 'WebView2 SDK loader changed'
        for filename in keys:
            (folder / filename).write_bytes(sdk.read(filename))
    return version, folder, [folder / filename for filename in keys]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--fetch-upstream', action='store_true')
    args = parser.parse_args()
    upstream = upstream_files(args.fetch_upstream)
    lock = json.loads((ROOT / 'package-lock.json').read_text(encoding='utf-8'))['packages']
    crates = {(p['name'], p['version']): p for p in tomllib.loads(
        (ROOT / 'src-tauri/Cargo.lock').read_text(encoding='utf-8'))['package']}
    texts = {}
    sections = []
    mpl = []

    def entry(label, expression, files, folder):
        references = []
        for file in files:
            body = read_text(file)
            key = sha256(body.encode()).hexdigest()[:16]
            references.append(f'  {file.relative_to(folder).as_posix()}  [{key}]')
            texts[key] = body
        if not references:
            raise ValueError(f'{label} has no packaged license file. Review the upstream source.')
        sections.append(f'{label}  ({expression})\n' + '\n'.join(references))

    sections.append('BROWSER AND SERVICE WORKER')
    for name in BROWSER:
        folder = ROOT / 'node_modules' / name
        package = json.loads((folder / 'package.json').read_text(encoding='utf-8'))
        assert package['version'] == lock['node_modules/' + name]['version'], name
        files = documents(folder)
        if name == 'pdfjs-dist':
            files.extend(documents(folder / 'wasm'))
        entry(f'{name} {package["version"]}', package['license'], files, folder)

    sections.append('WINDOWS APPLICATION, NORMAL CARGO GRAPH')
    native = windows()
    mpl_text = next(Path(p['manifest_path']).parent / 'LICENSE' for p in native if p['name'] == 'cssparser')
    for package in native:
        name, version, expression = (package[key] for key in ('name', 'version', 'license'))
        folder = Path(package['manifest_path']).parent
        files = documents(folder)
        if package['license_file']:
            declared = folder / package['license_file']
            if declared not in files:
                files.append(declared)
        if name == 'ring':
            for child in ('third_party/fiat', 'src/polyfill/once_cell'):
                files.extend(documents(folder / child))
        if name == 'selectors':
            entry(f'{name} {version}', expression, [mpl_text], mpl_text.parent)
        elif not files and name in ('alloc-stdlib', 'webview2-com', 'webview2-com-macros', 'webview2-com-sys'):
            notice = 'webview2-com' if name == 'webview2-com-sys' else name
            sections.append('Upstream notice for ' + name + ': ' + UPSTREAM[notice + '.txt'][0])
            entry(f'{name} {version}', expression, [upstream / (notice + '.txt')], upstream)
        else:
            entry(f'{name} {version}', expression, files, folder)
        if 'MPL-2.0' in expression:
            checksum = crates[name, version]['checksum']
            registry = folder.parents[2] / 'cache' / folder.parent.name / f'{name}-{version}.crate'
            assert sha256(registry.read_bytes()).hexdigest() == checksum, (name, version)
            mpl.append({'name': name, 'version': version, 'sha256': checksum,
                        'url': MPL_ARCHIVE.format(name=name, version=version)})

    release = re.search(r'^release: (.+)$', command('rustc', '-vV'), re.M)[1]
    rust = Path(command('rustc', '--print', 'sysroot')) / 'share' / 'doc' / 'rust'
    sections.append('WINDOWS STANDARD LIBRARY, SDK AND INSTALLER')
    webview_crate = next(Path(p['manifest_path']).parent for p in native if p['name'] == 'webview2-com-sys')
    sdk_version, sdk_folder, sdk_notices = webview2_sdk(upstream, args.fetch_upstream, webview_crate)
    entry(f'Microsoft WebView2 SDK {sdk_version} x64 loader', 'Microsoft BSD-style SDK grant', sdk_notices, sdk_folder)
    entry(f'Rust standard library {release}', 'See upstream Rust copyright inventory', [
        rust / 'COPYRIGHT-library.html', *sorted((rust / 'licenses').glob('*.txt')),
    ], rust)
    installer = ROOT / 'src-tauri' / 'target' / '.tauri' / 'NSIS'
    version_command = command(str(installer / 'makensis.exe'), '/VERSION')
    assert version_command == 'v3.13', 'Recheck the installed Tauri NSIS toolchain.'
    entry('NSIS 3.13 installer stub and bundled plugins', 'zlib/libpng, bzip2, CPL-1.0 and linking exception', [
        installer / 'COPYING',
    ], installer)

    entry('Tauri NSIS installer plugin and template', 'MIT OR Apache-2.0', [
        upstream / 'nsis-tauri-MIT.txt', upstream / 'nsis-tauri-Apache.txt',
    ], upstream)

    header = """Stillbrook third-party software notices

These upstream grants and notices apply independently of SSAL v1.0. Any rights
to obtain, change, or redistribute covered components under their licenses
remain available. The complete upstream notice texts appear below the index.

Browser scope includes the emitted application, PDF worker, and Workbox client
and service worker. Windows scope conservatively includes the normal locked
x64 Cargo graph and its proc-macro tooling. Build and test tooling is outside
that graph. Microsoft supplies the WebView2 Evergreen runtime and bootstrapper
from its own servers. The installer notice is independent of Stillbrook.

The SQLite amalgamation shipped via libsqlite3-sys is dedicated to the public
domain. Upstream notice and provenance: https://www.sqlite.org/copyright.html

Corresponding source is available for the following MPL 2.0 components through
the exact upstream crates.io archives below. Stillbrook applies no patches to
these crates. The same checksum-verified archives accompany official Windows
release packages as part of the third-party source attachment. If you received
a copy separately, use the archive URLs below. The source may be used under
the original MPL 2.0 terms: https://www.mozilla.org/MPL/2.0/

"""
    header += '\n\n'.join(f'{p["name"]} {p["version"]}\n{p["url"]}\nSHA-256 {p["sha256"]}' for p in mpl)
    header += f"""

NSIS 3.13 source, including its LZMA module:
https://sourceforge.net/projects/nsis/files/NSIS%203/3.13/nsis-3.13-src.tar.bz2/download
Tauri uses its published NSIS 3.13 binary package. Tauri's MIT/Apache-2.0
installer template and its independently licensed nsis_tauri_utils v0.5.3
plugin sources and notices:
https://github.com/tauri-apps/tauri/tree/tauri-cli-v2.12.6/crates/tauri-bundler/src/bundle/windows/nsis
https://github.com/tauri-apps/nsis-tauri-utils/tree/nsis_tauri_utils-v0.5.3
Rust standard library copyright file and sources for the toolchain:
https://github.com/rust-lang/rust/tree/{release}/library

See the separate Content Licenses reference for Scripture, audio, hymns,
font software, cross-reference data and artwork.
"""
    bundle = header + '\n' + '\n\n'.join(sections) + '\n\nNOTICE TEXTS\n\n'
    bundle += '\n\n'.join(f'[{key}]\n{text}' for key, text in sorted(texts.items())) + '\n'
    files = {'THIRD-PARTY-NOTICES.txt': bundle,
             'docs/MPL-SOURCES.json': json.dumps(mpl, indent=2, ensure_ascii=False) + '\n'}
    for name, value in files.items():
        file = ROOT / name
        if args.check:
            assert file.read_text(encoding='utf-8') == value, f'{name} has changed'
        else:
            file.write_text(value, encoding='utf-8', newline='\n')
    print(f'Verified {len(BROWSER)} browser packages, {len(native)} Windows crates and {len(mpl)} MPL source archives.')


if __name__ == '__main__':
    main()
