"""Read-only verification that runtime preparation preserved authored sources."""
from pathlib import Path
import hashlib
import json

root = Path(__file__).resolve().parents[1]
authority = json.loads((root / 'src/content/generated/runtime-authority.json').read_text(encoding='utf-8'))
changed = [name for name, expected in authority['sourceSha256'].items()
           if hashlib.sha256((root / name).read_bytes()).hexdigest() != expected]
pdfs = {
    '회사키우기_상세게임규칙서_v1.0.pdf': 'af087362e3e34aa2ef8514b401ab191ded5304076722c51017256020450ea865',
    '회사키우기_상세게임목표서_v1.0.pdf': '9217b30503e2b78b4af71d0e59ac23919b37cd49facf2b9763db547a5ae1d33e',
}
verified_pdfs = {name: hashlib.sha256((root / 'output/pdf' / name).read_bytes()).hexdigest() == expected
                 for name, expected in pdfs.items()}
manifest = json.loads((root / 'assets/imagegen/v1/manifest.json').read_text(encoding='utf-8'))
changed_images = [item['path'] for item in manifest['assets']
                  if hashlib.sha256((root / 'assets/imagegen/v1' / item['path']).read_bytes()).hexdigest() != item['sha256']]
report = {'status': 'PASS' if not changed and not changed_images and all(verified_pdfs.values()) else 'FAIL',
          'canonicalSources': len(authority['sourceSha256']), 'changedSources': changed,
          'pdfs': verified_pdfs, 'originalImages': len(manifest['assets']), 'changedImages': changed_images}
output = root / 'output/game'; output.mkdir(parents=True, exist_ok=True)
(output / 'source-preservation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=True))
if report['status'] != 'PASS': raise SystemExit(1)
