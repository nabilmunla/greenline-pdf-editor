# What a setup would install, unpacked into a folder - nothing is installed and nothing of Windows is touched
# (for trying a built copy beside an installed one):  python3 scripts/unpack-setup.py "<setup>.exe" <empty folder>
# Also writes "PDF Editor Setup.exe" next to the app - the update helper, the setup without its package, as the
# setup itself leaves it there - and prints each file's count and size. (installer/build.py wrote the layout.)
import io, json, os, struct, sys, tarfile
import zstandard

setup, out = sys.argv[1:3]
if os.path.isdir(out) and os.listdir(out):
    sys.exit('unpack-setup.py: the folder is not empty: ' + out)
b = open(setup, 'rb').read()
assert b.endswith(b'PDFEDSET'), 'not a setup of this app'
meta_len, pay_len = struct.unpack('<QQ', b[-24:-8])
meta = json.loads(b[-24 - meta_len:-24])
payload = b[-24 - meta_len - pay_len:-24 - meta_len]
tar = zstandard.ZstdDecompressor(max_window_size=2 ** 27).decompress(payload, max_output_size=2 ** 31 - 1)
n = total = 0
with tarfile.open(fileobj=io.BytesIO(tar)) as t:
    for m in t:
        rel = m.name.replace('\\', '/')
        assert m.isfile() and not rel.startswith('/') and '..' not in rel.split('/'), rel
        p = os.path.join(out, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'wb') as f:
            f.write(t.extractfile(m).read())
        n += 1; total += m.size
assert n == meta['files'] and total == meta['total'], (n, total, meta)
open(os.path.join(out, 'PDF Editor Setup.exe'), 'wb').write(b[:-24 - meta_len - pay_len])
print(f"version {meta['version']}, runtime {meta['runtime']}: {n} files, {total // 2 ** 20} MB -> {out}")