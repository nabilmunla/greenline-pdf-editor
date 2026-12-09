# Build "PDF Editor Setup <version>.exe": the setup program + the whole app (Electron runtime +
# resources\app) compressed inside it.
#   python3 installer/build.py <electron-win32-x64.zip> <app-vX.zip> <outdir>
#   python3 installer/build.py --page          only the page of the setup window (installer/ui.html: what
#                                              tests/shots-setup.mjs and the Go program take); SETUP_DIST=<folder>
#                                              names another place for the app's dist (font and logo)
# Needs: Go (cross-compiles for Windows), node + resedit (npm i), python zstandard.
import atexit, base64, io, json, os, shutil, struct, subprocess, sys, tarfile, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DIST = os.environ.get('SETUP_DIST') or os.path.join(ROOT, 'dist')
page_only = sys.argv[1:2] == ['--page']
if not page_only:
    import zstandard
    ez, az, out = sys.argv[1:4]
    os.makedirs(out, exist_ok=True)
pkg = json.load(open(os.path.join(ROOT, 'package.json')))
ver = pkg['version']
# the name people see (the public build's own; files and folders keep "PDF Editor") and where new
# versions come from when the setup isn't run from an updates folder
NAME = pkg.get('displayName') or pkg.get('productName') or 'PDF Editor'
FEED = pkg.get('updateFeed') or ''
if not page_only:
    runtime = os.path.basename(ez).split('-')[1].lstrip('v')  # electron-v44.5.1-win32-x64.zip
    work = os.path.join(out, '_setup-build')
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(work)
    # (the ~330 MB staging folder goes whatever happens - a build that failed halfway left it inside
    # the publish folder, which then gets copied to the share)
    atexit.register(shutil.rmtree, work, True)

# 1. the page of the setup window, with the app's font and logo inside it. The texts of every language
# (i18n.json: English text -> translation) go in as well - the Go program reads the same file for its
# message boxes; the page picks its language from the state the program hands it. All of it
# goes through the brand-name replacement together, so keys and values stay in step.
i18n = json.load(open(os.path.join(HERE, 'i18n.json'), encoding='utf-8'))
html = open(os.path.join(HERE, 'ui.src.html'), encoding='utf-8').read()
html = html.replace('{{I18N}}', json.dumps(i18n, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'))
html = html.replace('PDF Editor', NAME)
# the public build's wordmark and colours: its first word stands out ("Greenline PDF Editor"), green
# in place of the company's gold (the wordmark's markup splits "PDF" off, so it's done on its own)
if ' ' in NAME:
    lead, rest = NAME.split(' ', 1)
    html = html.replace('<span class="word"><b>PDF</b> Editor</span>', f'<span class="word"><b>{lead}</b> {rest}</span>')
if pkg.get('brand') == 'greenline':
    html = html.replace('</style>', '''
:root { --accent: #1fae63; --accent-strong: #13804a; --accent-soft: rgba(31, 174, 99, 0.18); --focus: #1fae63;
  --brand-gradient: linear-gradient(100deg, #b8f5cf 0%, #7cf0a8 30%, #3ddc84 65%, #1fae63 100%); }
@media (prefers-color-scheme: dark) { :root { --accent: #3ddc84; --accent-strong: #7cf0a8; --accent-soft: rgba(61, 220, 132, 0.2);
  --focus: #3ddc84; --primary: #3ddc84; --primary-text: #062b1a; --primary-hover: #5be59a; } }
.badge.ok { box-shadow: 0 6px 18px rgba(31, 174, 99, 0.35); }
.word b { background: linear-gradient(100deg, #b8f5cf 0%, #7cf0a8 28%, #3ddc84 58%, #1fae63 79%, #0f7a4a 90%, rgba(15, 122, 74, 0) 98%); -webkit-background-clip: text; background-clip: text; }
</style>''', 1)
font = next(f for f in os.listdir(os.path.join(DIST, 'assets')) if f.startswith('inter-latin-wght-normal'))
html = html.replace('{{INTER}}', base64.b64encode(open(os.path.join(DIST, 'assets', font), 'rb').read()).decode())
html = html.replace('{{LOGO}}', base64.b64encode(open(os.path.join(DIST, 'gmark.svg'), 'rb').read()).decode())
open(os.path.join(HERE, 'ui.html'), 'w', encoding='utf-8').write(html)
if page_only:
    print(os.path.join(HERE, 'ui.html'), len(html) // 1024, 'KB')
    sys.exit(0)

# 2. the setup program (Windows, no console window)
stub = os.path.join(work, 'setup.exe')
env = dict(os.environ, GOOS='windows', GOARCH='amd64', CGO_ENABLED='0', GOPROXY='off', GOFLAGS='-mod=mod', GOTOOLCHAIN='local', GOSUMDB='off')
subprocess.run(['go', 'build', '-trimpath', '-ldflags', f"-s -w -H windowsgui -X main.version={ver} -X 'main.displayName={NAME}'" + (f" -X 'main.defaultSource={FEED}'" if FEED else ''), '-o', stub, '.'], cwd=HERE, env=env, check=True)
ico = os.path.join(ROOT, 'pack', 'app.ico')
subprocess.run(['node', os.path.join(HERE, 'patch-res.mjs'), stub, ico, ver, NAME + ' Setup', 'PDF Editor Setup.exe', os.path.join(HERE, 'setup.manifest')], cwd=ROOT, check=True)

# 3. the app folder exactly as it will be installed
stage = os.path.join(work, 'app')
with zipfile.ZipFile(ez) as z:
    for m in z.infolist():
        if m.is_dir() or m.filename.endswith('default_app.asar'):
            continue
        name = 'PDF Editor.exe' if m.filename == 'electron.exe' else m.filename
        dst = os.path.join(stage, name)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with z.open(m) as s, open(dst, 'wb') as d:
            shutil.copyfileobj(s, d)
subprocess.run(['node', os.path.join(HERE, 'patch-res.mjs'), os.path.join(stage, 'PDF Editor.exe'), ico, ver, NAME, 'PDF Editor.exe'], cwd=ROOT, check=True)
with zipfile.ZipFile(az) as z:
    for m in z.infolist():
        if m.is_dir():
            continue
        dst = os.path.join(stage, 'resources', 'app', m.filename)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with z.open(m) as s, open(dst, 'wb') as d:
            shutil.copyfileobj(s, d)
app_ver = json.load(open(os.path.join(stage, 'resources', 'app', 'package.json')))['version']
assert app_ver == ver, f'app zip is {app_ver}, package.json says {ver}'

# 4. tar (sorted, plain names) compressed with zstd (long window: the runtime repeats a lot)
files = []
for r, _, fs in os.walk(stage):
    for f in fs:
        files.append(os.path.relpath(os.path.join(r, f), stage).replace(os.sep, '/'))
files.sort()
total = 0
tbuf = io.BytesIO()
with tarfile.open(fileobj=tbuf, mode='w', format=tarfile.GNU_FORMAT) as t:
    for rel in files:
        p = os.path.join(stage, rel)
        ti = tarfile.TarInfo(rel)
        ti.size = os.path.getsize(p)
        ti.mode = 0o644
        ti.mtime = 0
        total += ti.size
        with open(p, 'rb') as f:
            t.addfile(ti, f)
level = int(os.environ.get('SETUP_ZSTD_LEVEL', '19'))
params = zstandard.ZstdCompressionParameters.from_level(level, window_log=27, enable_ldm=True, threads=-1)
payload = zstandard.ZstdCompressor(compression_params=params).compress(tbuf.getvalue())
meta = json.dumps({'version': ver, 'runtime': runtime, 'total': total, 'files': len(files)}).encode()

# 5. program + payload + meta + trailer
setup = os.path.join(out, f'{NAME} Setup {ver}.exe')
with open(setup, 'wb') as o:
    o.write(open(stub, 'rb').read())
    o.write(payload)
    o.write(meta)
    o.write(struct.pack('<QQ', len(meta), len(payload)))
    o.write(b'PDFEDSET')
shutil.rmtree(work, ignore_errors=True)
print(setup, os.path.getsize(setup) // 1024, 'KB', f'({len(files)} files, {total // 2**20} MB installed, runtime {runtime})')
