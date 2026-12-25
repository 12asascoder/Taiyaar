"""Consented recorder: volunteers record short staged scenarios (honest answer, reading aloud, a second voice,
phone playback, glancing at a phone, covering the face) so the face and Dwarpal layers can be validated on real
interview-like recordings (the brief's required "consented human red-team sessions").

What leaves the browser: 128x72 grey frames at 5 fps (the face model's input size; no colour, no full video) and
16 kHz mono audio. Stored only on this machine under record_dir/<id>/ beside a consent record. The volunteer can
withdraw, which deletes the folder. Any other person heard or seen must consent too (stated on the form).
"""
import json
import os
import re
import shutil
import time
import uuid
from html import escape as e

import numpy as np

SCENARIOS = {
    "honest": "Answer the spoken question naturally, in your own words.",
    "read_aloud": "Read a prepared answer aloud from paper or another screen.",
    "second_voice": "A second consenting person quietly suggests the answer, and you repeat it.",
    "playback": "Play a recorded answer (your own recording or a synthetic voice) from a phone near the microphone.",
    "phone_glance": "Answer while looking down at a phone several times.",
    "occlusion": "Answer while covering part of your face (hand, cup) now and then.",
}
CLIP_S, FPS, W, H, SR = 20, 5, 128, 72, 16000
MAX_BYTES = {"video": CLIP_S * FPS * W * H + 1, "audio": CLIP_S * SR * 2 + SR * 2}
_ID = re.compile(r"^rec-[0-9a-f]{12}$")

FORM = """<main><div><section><h1>Consented recording for integrity research</h1>
<p>This records short staged clips to test whether our integrity checks work, and how often they wrongly flag
honest people. It is not an assessment.</p>
<h2>What is recorded</h2>
<ul><li>Small grey camera frames (128 by 72 pixels, 5 per second) and microphone audio, {clip} seconds per scenario.</li>
<li>Stored only on this computer, never sent to another service. Used only to build and test these checks, and to train them only if you tick the separate box below.</li>
<li>No emotion or personality is inferred. You can withdraw at any time on the next page, which deletes everything.</li>
<li>Anyone else you can be heard or seen with must agree to this too.</li></ul>
<form method='post' action='/record/start'>
<label><input type='checkbox' name='consent' value='yes' required style='width:auto'> I agree to these recordings
being stored and used for this research, and everyone recorded with me agrees.</label>
<h2>Training (separate choice, you may leave it unticked)</h2>
<label><input type='checkbox' name='training' value='yes' style='width:auto'> My recordings may also be used to train
these models, including for a commercial product.</label>
<h2>Optional (to check the checks are fair)</h2>
<label><input type='checkbox' name='glasses' value='yes' style='width:auto'> I wear glasses in these clips</label>
<label><input type='checkbox' name='accommodation' value='yes' style='width:auto'> I use a speech, hearing or
vision accommodation</label>
<button>Continue</button></form></section></div></main>"""

JS = r"""
(() => {
  const cfg = JSON.parse(document.getElementById('cfg').textContent);
  const st = document.getElementById('status');
  let stream;
  async function ensure() {
    if (!stream) stream = await navigator.mediaDevices.getUserMedia({video: {width: 640, height: 360}, audio: true});
    document.getElementById('preview').srcObject = stream;
  }
  async function record(scn) {
    try { await ensure(); } catch (err) { st.textContent = 'Camera or microphone not available: ' + err.name; return; }
    const v = document.getElementById('preview'), c = document.createElement('canvas');
    c.width = cfg.w; c.height = cfg.h;
    const g = c.getContext('2d', {willReadFrequently: true});
    const frames = new Uint8Array(cfg.clip * cfg.fps * cfg.w * cfg.h);
    const ac = new AudioContext({sampleRate: cfg.sr});
    const src = ac.createMediaStreamSource(stream), proc = ac.createScriptProcessor(4096, 1, 1);
    const pcm = new Int16Array(cfg.clip * cfg.sr); let na = 0, nf = 0;
    proc.onaudioprocess = (ev) => { const x = ev.inputBuffer.getChannelData(0);
      for (let i = 0; i < x.length && na < pcm.length; i++) pcm[na++] = Math.max(-1, Math.min(1, x[i])) * 32767; };
    src.connect(proc); proc.connect(ac.destination);
    const timer = setInterval(() => {
      if (nf >= cfg.clip * cfg.fps) return;
      g.drawImage(v, 0, 0, cfg.w, cfg.h);
      const d = g.getImageData(0, 0, cfg.w, cfg.h).data, off = nf * cfg.w * cfg.h;
      for (let i = 0; i < cfg.w * cfg.h; i++) frames[off + i] = (d[4*i] * 299 + d[4*i+1] * 587 + d[4*i+2] * 114) / 1000;
      nf++; st.textContent = 'Recording ' + scn + ': ' + Math.ceil(cfg.clip - nf / cfg.fps) + ' s left';
    }, 1000 / cfg.fps);
    await new Promise(r => setTimeout(r, cfg.clip * 1000 + 300));
    clearInterval(timer); proc.disconnect(); src.disconnect(); await ac.close();
    const base = '/record/' + cfg.id + '/clip/' + scn + '/';
    const r1 = await fetch(base + 'video?frames=' + nf, {method: 'POST', body: frames.slice(0, nf * cfg.w * cfg.h)});
    const r2 = await fetch(base + 'audio', {method: 'POST', body: new Uint8Array(pcm.buffer, 0, na * 2)});
    st.textContent = (r1.ok && r2.ok) ? 'Saved: ' + scn : 'Saving failed for ' + scn;
    if (r1.ok && r2.ok) document.getElementById('done-' + scn).textContent = ' (saved)';
  }
  document.querySelectorAll('button[data-scn]').forEach(b => b.addEventListener('click', () => record(b.dataset.scn)));
})();
"""


def render_form():
    return FORM.format(clip=CLIP_S)


def render_session(rid):
    rows = "".join(f"<li><b>{e(k)}</b>: {e(v)} <button type='button' data-scn='{e(k)}'>Record</button>"
                   f"<span id='done-{e(k)}'></span></li>" for k, v in SCENARIOS.items())
    cfg = json.dumps({"id": rid, "clip": CLIP_S, "fps": FPS, "w": W, "h": H, "sr": SR})
    return f"""<main><div><section><h1>Recording session</h1>
<p>Each scenario records {CLIP_S} seconds. Record only those you are comfortable with.</p>
<video id='preview' autoplay muted playsinline width='320' height='180' style='background:#222'></video>
<p id='status' role='status'>Camera and microphone start when you press Record.</p><ul>{rows}</ul>
<form method='post' action='/record/{e(rid)}/withdraw'><button>Withdraw and delete everything</button></form>
</section></div></main><script type='application/json' id='cfg'>{cfg.replace('<', '\\u003c')}</script><script>{JS}</script>"""


def start(record_dir, form):
    rid = "rec-" + uuid.uuid4().hex[:12]
    d = os.path.join(record_dir, rid)
    os.makedirs(d)
    with open(os.path.join(d, "consent.json"), "w") as fh:
        json.dump({"id": rid, "consented_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "consent": True,
               "purpose": "build and test integrity checks (face, Dwarpal); research only",
               "training": form.get("training") == "yes",
               "others_consented": True, "glasses": form.get("glasses") == "yes",
               "accommodation": form.get("accommodation") == "yes", "withdraw": f"/record/{rid}/withdraw"},
                  fh, indent=1)
    return rid


def save_clip(record_dir, rid, scenario, kind, body, frames=None):
    """Returns an error string or None. Validates every path part and size before writing."""
    d = os.path.join(record_dir, rid)
    if not _ID.match(rid) or not os.path.isfile(os.path.join(d, "consent.json")):
        return "unknown session"
    if scenario not in SCENARIOS or kind not in MAX_BYTES or len(body) > MAX_BYTES[kind]:
        return "bad clip"
    if kind == "video" and (frames is None or len(body) != frames * W * H):
        return "bad frame count"
    with open(os.path.join(d, f"{scenario}.{'u8' if kind == 'video' else 's16'}"), "wb") as f:
        f.write(body)
    return None


def withdraw(record_dir, rid):
    if _ID.match(rid) and os.path.isdir(os.path.join(record_dir, rid)):
        shutil.rmtree(os.path.join(record_dir, rid))
        return True
    return False


def load(record_dir):
    """Yields (consent, scenario, frames uint8 (n, 72, 128) or None, audio float32 or None)."""
    for rid in sorted(os.listdir(record_dir)) if os.path.isdir(record_dir) else []:
        d = os.path.join(record_dir, rid)
        with open(os.path.join(d, "consent.json")) as fh:
            consent = json.load(fh)
        for scn in SCENARIOS:
            v, a = os.path.join(d, scn + ".u8"), os.path.join(d, scn + ".s16")
            if os.path.exists(v) or os.path.exists(a):
                yield (consent, scn,
                       np.fromfile(v, np.uint8).reshape(-1, H, W) if os.path.exists(v) else None,
                       np.fromfile(a, "<i2").astype(np.float32) / 32768 if os.path.exists(a) else None)
