// The Taiyaar Agent's spoken voice: the browser's speech synthesis, opt-in (decision D-061, an exception to rule 1 like
// the transcript in D-056). Uses only a voice that runs on this device, so the text is never sent to a voice service.
export const voiceSupported = typeof window !== 'undefined' && 'speechSynthesis' in window

function pickVoice() {
  const all = speechSynthesis.getVoices().filter(v => v.lang.startsWith('en') && v.localService)
  return all.find(v => v.default) ?? all[0] ?? null
}

/** Speaks the text, then calls onEnd. Also calls onEnd if no on-device voice exists, so the turn always passes on. */
export function speak(text: string, onEnd: () => void) {
  const v = voiceSupported ? pickVoice() : null
  if (!v) { onEnd(); return }
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.voice = v; u.lang = v.lang
  let done = false
  const end = () => { if (!done) { done = true; onEnd() } }
  u.onend = end; u.onerror = end
  speechSynthesis.speak(u)
}

export function stopSpeaking() { if (voiceSupported) speechSynthesis.cancel() }
