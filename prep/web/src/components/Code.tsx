import { useState } from 'react'

export function Code({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="codebox">
      {lang && <span className="lang">{lang.toUpperCase()}</span>}
      <button className="copy" onClick={() => navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200) })}>
        {copied ? 'Copied' : 'Copy'}
      </button>
      <pre className="code"><code>{code}</code></pre>
    </div>
  )
}
