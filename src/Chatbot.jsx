// HR Assistant: a chat window on the admin pages that answers questions from live data.
// The rules live in chatbot/parse.js (understanding the question) and chatbot/answer.js (the queries).
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Shared.jsx'
import { ask, SUGGESTIONS } from './chatbot/answer.js'

// Sparkles: one large four-point star plus two small ones.
const ChatIcon = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M10 3.5c.4 3.6 2.4 5.6 6 6-3.6.4-5.6 2.4-6 6-.4-3.6-2.4-5.6-6-6 3.6-.4 5.6-2.4 6-6z" />
    <path d="M18 13c.2 1.8 1.2 2.8 3 3-1.8.2-2.8 1.2-3 3-.2-1.8-1.2-2.8-3-3 1.8-.2 2.8-1.2 3-3z" />
    <path d="M17.5 2.5c.15 1.2.8 1.85 2 2-1.2.15-1.85.8-2 2-.15-1.2-.8-1.85-2-2 1.2-.15 1.85-.8 2-2z" />
  </svg>
)
const SendIcon = () => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 12 20 4l-6 16-3-7z" /><path d="m11 13 9-9" />
  </svg>
)

const WELCOME = {
  from: 'bot',
  text: "Hi! I'm your **AI Assistant**. Ask me about tasks, attendance, leave, holidays, birthdays or employee details, and I'll look it up for you.",
  chips: SUGGESTIONS.slice(0, 4),
}

// Shows **bold** text and line breaks from a reply.
function Rich({ text }) {
  return text.split('\n').map((line, i) => (
    <p key={i}>
      {line.split(/(\*\*[^*]+\*\*)/).map((part, j) =>
        part.length > 4 && part.startsWith('**') && part.endsWith('**') ? <b key={j}>{part.slice(2, -2)}</b> : part)}
    </p>
  ))
}

export default function Chatbot({ go }) {
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState([WELCOME])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const ctx = useRef(null)         // the previous question, for follow-ups like "and last month?"
  const asked = useRef([])         // earlier questions, for the Up arrow
  const recall = useRef(-1)
  const endRef = useRef()
  const inputRef = useRef()

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [msgs, busy, open])
  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  // value: what is asked; label: what is shown in the chat (for "Did you mean" choices)
  async function send(value, label) {
    const text = value.trim()
    if (!text || busy) return
    setMsgs((m) => [...m, { from: 'me', text: label || text }])
    setInput('')
    asked.current = [text, ...asked.current.filter((x) => x !== text)].slice(0, 20)
    recall.current = -1
    setBusy(true)
    const started = Date.now()
    let reply
    try {
      const r = await ask(text, ctx.current)
      ctx.current = r.ctx
      reply = r.reply
    } catch (e) {
      reply = { text: `Sorry, I couldn't load that just now (${e?.message || 'network error'}). Please try again.` }
    }
    const wait = 350 - (Date.now() - started) // short pause so the typing dots don't flash
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    setMsgs((m) => [...m, { from: 'bot', ...reply }])
    setBusy(false)
    inputRef.current?.focus()
  }

  function onKeyDown(e) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    const list = asked.current
    if (!list.length) return
    e.preventDefault()
    recall.current = Math.max(-1, Math.min(list.length - 1, recall.current + (e.key === 'ArrowUp' ? 1 : -1)))
    setInput(recall.current < 0 ? '' : list[recall.current])
  }

  function openPage(tab) {
    go(tab)
    if (window.innerWidth < 640) setOpen(false)
  }

  function clear() {
    setMsgs([WELCOME])
    ctx.current = null
  }

  const last = msgs.length - 1

  return (
    <>
      {!open && (
        <button className="cb-fab" onClick={() => setOpen(true)} aria-label="Open AI Assistant" title="AI Assistant">
          <ChatIcon />
        </button>
      )}

      {open && (
        <section className="cb-panel" role="dialog" aria-label="AI Assistant">
          <header className="cb-head">
            <div className="cb-avatar"><ChatIcon size={20} /></div>
            <div className="grow">
              <b>AI Assistant</b>
              <small>Answers from your live data</small>
            </div>
            <button className="ghost sm" onClick={clear} title="Start a new conversation">Clear</button>
            <button className="ghost sm" onClick={() => setOpen(false)} aria-label="Close"><Icon name="x" /></button>
          </header>

          <div className="cb-body" aria-live="polite">
            {msgs.map((m, i) => (
              <div key={i} className={'cb-msg ' + m.from}>
                <div className="cb-bubble">
                  <Rich text={m.text} />
                  {m.items?.length > 0 && (
                    <ul className="cb-items">
                      {m.items.map((x, j) => (
                        <li key={j}>
                          <div className="grow">
                            <b>{x.title}</b>
                            {x.sub && <small>{x.sub}</small>}
                          </div>
                          {x.tag && <span className={'tag ' + (x.tone || '')}>{x.tag}</span>}
                        </li>
                      ))}
                      {m.more > 0 && <li className="cb-more">and {m.more} more</li>}
                    </ul>
                  )}
                  {m.actions?.length > 0 && (
                    <div className="cb-actions">
                      {m.actions.map((a) => (
                        <button key={a.tab} className="ghost sm" onClick={() => openPage(a.tab)}>
                          {a.label} <Icon name="arrow" size={14} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {i === last && !busy && (m.choices?.length > 0 || m.chips?.length > 0) && (
                  <div className="chips cb-chips">
                    {m.choices?.map((c) => (
                      <button key={c.value} className="chip" onClick={() => send(c.value, c.label)}>{c.label}</button>
                    ))}
                    {m.chips?.map((c) => (
                      <button key={c} className="chip" onClick={() => send(c)}>{c}</button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="cb-msg bot">
                <div className="cb-bubble cb-typing" aria-label="Looking it up"><span /><span /><span /></div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form className="cb-input" onSubmit={(e) => { e.preventDefault(); send(input) }}>
            <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKeyDown}
              placeholder="Ask about tasks, attendance, leave..." aria-label="Your question" maxLength={300} autoComplete="off" />
            <button disabled={busy || !input.trim()} aria-label="Send"><SendIcon /></button>
          </form>
        </section>
      )}
    </>
  )
}
