# The Android app's launcher icon and launch picture, made from the app's existing artwork:
# img/icon-512-maskable.png (the icon the installed website already uses, drawn with room
# around the logo for Android's round and squircle masks) and img/logo-white.png. Nothing is
# drawn anew: the pictures are only scaled and placed. Run by hand when either picture
# changes (needs: pip install playwright; playwright install chromium):
#   python3 native/android-art.py
# It writes into android/app/src/main/res and prints the icon's own background colour, which
# native/configure-android.mjs writes into the project.
import base64, json, pathlib
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
RES = ROOT / 'android/app/src/main/res'
data = lambda p: 'data:image/png;base64,' + base64.b64encode((ROOT / p).read_bytes()).decode()
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
JS = """async ([icon, logo, jobs]) => {
  const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const I = await load(icon), L = await load(logo);
  const probe = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d');
  probe.drawImage(I, 0, 0, 8, 8, 0, 0, 8, 8);
  const [r, g, b] = probe.getImageData(1, 1, 1, 1).data;
  const ground = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  const out = {};
  for (const j of jobs) {
    const c = Object.assign(document.createElement('canvas'), { width: j.w, height: j.h }), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    if (j.kind === 'foreground') {
      // Android shows the middle two thirds of this layer; the icon keeps its logo inside its
      // middle four fifths. So the icon is drawn at 5/6 of the layer, and its logo is whole.
      const s = j.w * 5 / 6; x.drawImage(I, (j.w - s) / 2, (j.h - s) / 2, s, s);
    } else if (j.kind === 'icon' || j.kind === 'round') {
      if (j.kind === 'round') { x.beginPath(); x.arc(j.w / 2, j.h / 2, j.w / 2, 0, 2 * Math.PI); x.clip(); }
      x.drawImage(I, 0, 0, j.w, j.h);
    } else { // the launch picture of older Androids: the icon's ground with the white logo in the middle
      x.fillStyle = ground; x.fillRect(0, 0, j.w, j.h);
      const w = Math.min(j.w, j.h) * 0.42, h = w * L.height / L.width; x.drawImage(L, (j.w - w) / 2, (j.h - h) / 2, w, h);
    }
    out[j.path] = c.toDataURL('image/png').split(',')[1];
  }
  return { ground, out };
}"""
jobs = []
for name, k in DENSITIES.items():
    jobs.append({'kind': 'foreground', 'w': round(108 * k), 'h': round(108 * k), 'path': f'mipmap-{name}/ic_launcher_foreground.png'})
    jobs.append({'kind': 'icon', 'w': round(48 * k), 'h': round(48 * k), 'path': f'mipmap-{name}/ic_launcher.png'})
    jobs.append({'kind': 'round', 'w': round(48 * k), 'h': round(48 * k), 'path': f'mipmap-{name}/ic_launcher_round.png'})
    jobs.append({'kind': 'splash', 'w': round(320 * k), 'h': round(480 * k), 'path': f'drawable-port-{name}/splash.png'})
    jobs.append({'kind': 'splash', 'w': round(480 * k), 'h': round(320 * k), 'path': f'drawable-land-{name}/splash.png'})
jobs.append({'kind': 'splash', 'w': 480, 'h': 320, 'path': 'drawable/splash.png'})
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    made = pg.evaluate(JS, [data('img/icon-512-maskable.png'), data('img/logo-white.png'), jobs])
    b.close()
for path, b64 in made['out'].items():
    f = RES / path; f.parent.mkdir(parents=True, exist_ok=True); f.write_bytes(base64.b64decode(b64))
(ROOT / 'native/android/art.json').write_text(json.dumps({'ground': made['ground']}) + '\n')
print('wrote', len(made['out']), 'pictures; the icon ground is', made['ground'])
