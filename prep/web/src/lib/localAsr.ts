// Records the answer and has the Taiyaar server transcribe it (asr/). Sends 16 kHz mono WAV.
export async function recordAnswer() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const chunks: Blob[] = []
  const rec = new MediaRecorder(stream)
  rec.ondataavailable = e => chunks.push(e.data)
  rec.start()
  return {
    /** Stops recording and returns the text. */
    async finish(): Promise<string> {
      await new Promise(done => { rec.onstop = done; rec.stop() })
      stream.getTracks().forEach(t => t.stop())
      const res = await fetch('/api/transcribe', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: await toWav(new Blob(chunks)) })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error ?? 'request failed')
      return data.text
    },
    cancel() { if (rec.state !== 'inactive') rec.stop(); stream.getTracks().forEach(t => t.stop()) },
  }
}

async function toWav(blob: Blob) {
  const ctx = new AudioContext()
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer())
  await ctx.close()
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000)
  const src = off.createBufferSource()
  src.buffer = decoded
  src.connect(off.destination)
  src.start()
  const pcm = (await off.startRendering()).getChannelData(0)
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2))
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF'); view.setUint32(4, 36 + pcm.length * 2, true); text(8, 'WAVE'); text(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, pcm.length * 2, true)
  pcm.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true))
  return view.buffer
}
