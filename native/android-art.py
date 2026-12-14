# The Android app's launcher icon, launch picture and run-notice icon, made from the app's
# existing artwork: img/icon-512-maskable.png (the icon the installed website already uses,
# drawn with room around the logo for Android's round and squircle masks), img/logo-white.png
# and img/mark-white.png (the R with the runner: the small icon of the notice a run shows,
# Uri's choice of Dec 14, 2026, from a picture that showed it beside a solid runner and the
# arrow it replaces). The launcher icon also gets the logo's shape alone ("monochrome"), for
# phones whose owner switched "Themed icons" on: Android paints it in two tones of the
# wallpaper, so there the phone chooses the logo's colours (Uri's yes, Dec 14, 2026).
# Nothing is drawn anew: the pictures are only scaled and placed. Run by hand when either picture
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
JS = """async ([icon, logo, mark, jobs]) => {
  const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const I = await load(icon), L = await load(logo), M = await load(mark);
  // Where the mark's own drawing lies in its file: Android shows a notice icon small, so the
  // drawing fills the icon and the file's empty margin is left out.
  const pixels = (P) => { const c = Object.assign(document.createElement('canvas'), { width: P.width, height: P.height }).getContext('2d'); c.drawImage(P, 0, 0); return c.getImageData(0, 0, P.width, P.height).data; };
  // The smallest box around the pixels of a picture that pass a test.
  const around = (P, test) => { const d = pixels(P), b = [P.width, P.height, 0, 0]; for (let i = 0; i < d.length; i += 4) if (test(d[i], d[i + 1], d[i + 2], d[i + 3])) { const px = (i / 4) % P.width, py = Math.floor(i / 4 / P.width); b[0] = Math.min(b[0], px); b[1] = Math.min(b[1], py); b[2] = Math.max(b[2], px); b[3] = Math.max(b[3], py); } return b; };
  const drawn = (r, g, b, a) => a > 40;
  const box = around(M, drawn);
  const probe = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d');
  probe.drawImage(I, 0, 0, 8, 8, 0, 0, 8, 8);
  const [r, g, b] = probe.getImageData(1, 1, 1, 1).data;
  const ground = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  // Where the logo lies in the icon (whatever is not the icon's ground), and where the white
  // logo's own drawing lies in its file: the one-colour layer puts the second on the first.
  const inIcon = around(I, (pr, pg, pb) => Math.abs(pr - r) + Math.abs(pg - g) + Math.abs(pb - b) > 60), inLogo = around(L, drawn);
  const out = {};
  for (const j of jobs) {
    const c = Object.assign(document.createElement('canvas'), { width: j.w, height: j.h }), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    if (j.kind === 'foreground') {
      // Android shows the middle two thirds of this layer; the icon keeps its logo inside its
      // middle four fifths. So the icon is drawn at 5/6 of the layer, and its logo is whole.
      const s = j.w * 5 / 6; x.drawImage(I, (j.w - s) / 2, (j.h - s) / 2, s, s);
    } else if (j.kind === 'monochrome') {
      // The same place as the coloured layer above: the icon at 5/6 of the layer.
      const s = j.w * 5 / 6 / I.width, o = (j.w - j.w * 5 / 6) / 2;
      x.drawImage(L, inLogo[0], inLogo[1], inLogo[2] - inLogo[0] + 1, inLogo[3] - inLogo[1] + 1, o + inIcon[0] * s, o + inIcon[1] * s, (inIcon[2] - inIcon[0] + 1) * s, (inIcon[3] - inIcon[1] + 1) * s);
    } else if (j.kind === 'notice') {
      // Android keeps only this icon's shape and paints it itself. Its guide leaves one
      // twelfth of the box free around the drawing: the longer side takes 22 of the 24.
      const w = box[2] - box[0] + 1, h = box[3] - box[1] + 1, k = j.w * 22 / 24 / Math.max(w, h);
      x.drawImage(M, box[0], box[1], w, h, (j.w - w * k) / 2, (j.h - h * k) / 2, w * k, h * k);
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
    jobs.append({'kind': 'monochrome', 'w': round(108 * k), 'h': round(108 * k), 'path': f'mipmap-{name}/ic_launcher_monochrome.png'})
    jobs.append({'kind': 'icon', 'w': round(48 * k), 'h': round(48 * k), 'path': f'mipmap-{name}/ic_launcher.png'})
    jobs.append({'kind': 'round', 'w': round(48 * k), 'h': round(48 * k), 'path': f'mipmap-{name}/ic_launcher_round.png'})
    jobs.append({'kind': 'splash', 'w': round(320 * k), 'h': round(480 * k), 'path': f'drawable-port-{name}/splash.png'})
    jobs.append({'kind': 'splash', 'w': round(480 * k), 'h': round(320 * k), 'path': f'drawable-land-{name}/splash.png'})
    jobs.append({'kind': 'notice', 'w': round(24 * k), 'h': round(24 * k), 'path': f'drawable-{name}/ic_run_notice.png'})
jobs.append({'kind': 'splash', 'w': 480, 'h': 320, 'path': 'drawable/splash.png'})
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    made = pg.evaluate(JS, [data('img/icon-512-maskable.png'), data('img/logo-white.png'), data('img/mark-white.png'), jobs])
    b.close()
for path, b64 in made['out'].items():
    f = RES / path; f.parent.mkdir(parents=True, exist_ok=True); f.write_bytes(base64.b64decode(b64))
(ROOT / 'native/android/art.json').write_text(json.dumps({'ground': made['ground']}) + '\n')
print('wrote', len(made['out']), 'pictures; the icon ground is', made['ground'])
