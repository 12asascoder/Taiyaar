// Port of the Taiyaar Agent recorder (host/refhost.py PLAYER_JS): typing timing and sizes, pastes and focus changes.
// Never records which keys were pressed. The events go only to the engine's review of this session.
export type EditorEvent = { family: string; type: string; ts: number; payload: Record<string, number | string> }

export function recordEditor(box: HTMLTextAreaElement) {
  const events: EditorEvent[] = []
  let burst: { n: number; iv: number[] } | null = null, dels = 0, lastKey = 0
  const now = () => Date.now() / 1000
  const emit = (family: string, type: string, payload: Record<string, number | string> = {}) => events.push({ family, type, ts: now(), payload })
  const flush = () => {
    if (burst && burst.iv.length) {
      const m = burst.iv.reduce((a, b) => a + b, 0) / burst.iv.length
      const sd = Math.sqrt(burst.iv.reduce((a, b) => a + (b - m) ** 2, 0) / burst.iv.length)
      emit('editor', 'insert', { n: burst.n, via: 'key', key_ms_mean: Math.round(m * 10) / 10, key_ms_sd: Math.round(sd * 10) / 10 })
    } else if (burst && burst.n) emit('editor', 'insert', { n: burst.n, via: 'key', key_ms_mean: 150, key_ms_sd: 0 })
    burst = null
    if (dels) { emit('editor', 'delete', { n: dels }); dels = 0 }
  }
  const onKey = (e: KeyboardEvent) => {
    const t = performance.now()
    if (e.key === 'Backspace' || e.key === 'Delete') { if (burst) { const d = dels; dels = 0; flush(); dels = d } dels++; lastKey = t; return }
    if (e.key.length !== 1 && e.key !== 'Enter' && e.key !== 'Tab') return
    if (dels) { const b = burst; burst = null; flush(); burst = b }
    if (!burst || t - lastKey > 1000) { flush(); burst = { n: 0, iv: [] } } else burst.iv.push(t - lastKey)
    burst.n++; lastKey = t
  }
  const onPaste = (e: ClipboardEvent) => { flush(); emit('editor', 'insert', { n: (e.clipboardData?.getData('text') || '').length, via: 'paste' }) }
  const onInput = (e: Event) => {
    const ie = e as InputEvent, t = ie.inputType || '', k = (ie.data || '').length
    if (ie.isComposing || t === 'insertFromPaste' || !t.startsWith('insert') || performance.now() - lastKey < 100) return
    if (t === 'insertFromDrop') { flush(); emit('editor', 'insert', { n: k || 1, via: 'paste' }); return }
    if (k) { flush(); emit('editor', 'insert', { n: k, via: 'composition' }) }
  }
  const onBlur = () => { flush(); emit('focus', 'blur') }
  const onFocus = () => emit('focus', 'focus')
  box.addEventListener('keydown', onKey); box.addEventListener('paste', onPaste); box.addEventListener('input', onInput)
  window.addEventListener('blur', onBlur); window.addEventListener('focus', onFocus)
  emit('session', 'started')
  return {
    /** Ends the session and returns its events. Only the answer's length is kept, never the code. */
    finish(answerLength: number) {
      flush(); emit('editor', 'submitted', { answer_len: answerLength })
      return events.splice(0)
    },
    stop() {
      box.removeEventListener('keydown', onKey); box.removeEventListener('paste', onPaste); box.removeEventListener('input', onInput)
      window.removeEventListener('blur', onBlur); window.removeEventListener('focus', onFocus)
    },
  }
}
