import { Fragment, useEffect, useState } from 'react'
import { supabase } from './supabase.js'

export const initials = (name = '') =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'

const PATHS = {
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2 .7 3.5 2.7 3.5 5.7" /></>,
  check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.8 2.8L16 9.5" /></>,
  plane: <><path d="M3 13.5 21 6l-4 14-5-5-3 4v-5.5z" /><path d="m12 15 9-9" /></>,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5M12 16h.01" /></>,
  inbox: <><path d="M3 13h5l1.5 3h5L16 13h5" /><path d="M5 5h14l2 8v6H3v-6z" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></>,
  edit: <><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  clipboard: <><rect x="5" y="4.5" width="14" height="16.5" rx="2" /><path d="M9 4.5V3h6v1.5M9 11h6M9 15h4" /></>,
  lock: <><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>,
}

// Centered dialog. Closes on Escape or a click on the dimmed background.
export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [onClose])
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="card-head">
          <h3 id="modal-title">{title}</h3>
          <button className="ghost sm" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export const Icon = ({ name, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>
)

// Stat tile: number, label and optional sub line on the left, icon on the right.
// With onClick it becomes a button.
export function Tile({ tone, icon, value, label, sub, onClick }) {
  const body = (
    <>
      <div>
        <b>{value}</b>
        <div className="lbl">{label}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <div className="ico"><Icon name={icon} size={22} /></div>
    </>
  )
  return onClick
    ? <button className={`tile ${tone}`} onClick={onClick}>{body}</button>
    : <div className={`tile ${tone}`}>{body}</div>
}

// Small "Manual" tag shown next to a check-in / check-out time entered by the admin.
// which = 'check_in' | 'check_out'
export function ManualTag({ at, which }) {
  if (!at?.[`${which}_by_admin`]) return null
  const when = at.edited_at
    ? new Date(at.edited_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : ''
  const tip = `Entered by admin${when ? ` on ${when}` : ''}${at.edit_reason ? ` — ${at.edit_reason}` : ''}`
  return <span className="tag manual" title={tip} aria-label={tip}>Manual</span>
}

// Sidebar menu. tabs = [[key, label, icon, group], ...]
// A group heading is shown before the first item of each group.
export const Tabs = ({ tabs, tab, setTab }) => (
  <nav>
    {tabs.map(([k, l, icon, group], i) => (
      <Fragment key={k}>
        {group && group !== tabs[i - 1]?.[3] && <div className="nav-group">{group}</div>}
        <button className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>
          <Icon name={icon} size={18} /><span>{l}</span>
        </button>
      </Fragment>
    ))}
  </nav>
)

export function ChangePassword() {
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState('')
  async function go(e) {
    e.preventDefault()
    if (pw.length < 6) return setMsg('Use at least 6 characters')
    const { error } = await supabase.auth.updateUser({ password: pw })
    setMsg(error ? error.message : 'Password changed')
    setPw('')
  }
  return (
    <form onSubmit={go} className="card">
      <h3>Change password</h3>
      <input type="password" placeholder="New password" value={pw} onChange={(e) => setPw(e.target.value)} />
      <button>Save password</button>
      <p>{msg}</p>
    </form>
  )
}

// Private selfie: loads a temporary link only when "View" is pressed.
export function Selfie({ path }) {
  const [url, setUrl] = useState('')
  if (!path) return '-'
  async function show() {
    const { data } = await supabase.storage.from('selfies').createSignedUrl(path, 120)
    setUrl(data?.signedUrl || '')
  }
  return url
    ? <img src={url} className="selfie" onClick={() => setUrl('')} alt="Selfie" />
    : <button className="sm" onClick={show}>View</button>
}
