import { Fragment, useEffect, useState } from 'react'
import { supabase, calType, fmtClock } from './supabase.js'

// 12-hour time picker: hour, minute, AM/PM. value / onChange use 'HH:MM' (24-hour), or '' for no time.
// (<input type="time"> follows the computer's region settings, so it can't be forced to 12-hour.)
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'))
export function Time12({ id, value, onChange }) {
  const [h, m] = value ? value.split(':') : ['', '']
  const hour = h === '' ? '' : String(+h % 12 || 12)
  const ap = h !== '' && +h >= 12 ? 'PM' : 'AM'
  const set = (nh, nm, nap) => {
    if (!nh) return onChange('')
    const h24 = (+nh % 12) + (nap === 'PM' ? 12 : 0)
    onChange(`${String(h24).padStart(2, '0')}:${nm}`)
  }
  // Choosing an hour first: 8 to 11 default to AM, 12 and 1 to 7 to PM (office hours).
  const pickHour = (nh) => set(nh, m || '00', h !== '' ? ap : +nh >= 8 && +nh <= 11 ? 'AM' : 'PM')
  const minutes = m && !MINUTES.includes(m) ? [...MINUTES, m].sort() : MINUTES
  return (
    <div className="time12">
      <select id={id} aria-label="Hour" value={hour} onChange={(e) => pickHour(e.target.value)}>
        {/* Choosing "Hour" again removes the time. */}
        <option value="">Hour</option>
        {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <select aria-label="Minute" value={m} disabled={!hour} onChange={(e) => set(hour, e.target.value, ap)}>
        {!hour && <option value="">Minute</option>}
        {minutes.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <select aria-label="AM or PM" value={hour ? ap : ''} disabled={!hour} onChange={(e) => set(hour, m, e.target.value)}>
        {!hour && <option value="">AM/PM</option>}
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </div>
  )
}

// A calendar day cell's entries (already in calOrder): the first two, then "+N more".
// `off` is shown when there are no entries (e.g. "Sunday").
export function CalEntries({ list = [], off }) {
  if (!list.length) return off ? <span className="cal-line">{off}</span> : null
  return (
    <>
      {list.slice(0, 2).map((c) => (
        <span key={c.id} className={'cal-line' + (c.time ? ' timed' : '')} title={`${c.title || calType(c.type).label}${c.time ? ` · ${fmtClock(c.time)}` : ''}`}>
          {c.time && <small>{fmtClock(c.time)} </small>}{c.title || calType(c.type).label}
        </span>
      ))}
      {list.length > 2 && <span className="cal-more">+{list.length - 2} more</span>}
    </>
  )
}

export const initials = (name = '') =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'

// Turns a chosen image into a square 400x400 JPEG (center crop), so uploads stay small.
export async function squarePhoto(file) {
  const img = await createImageBitmap(file)
  const side = Math.min(img.width, img.height)
  const c = document.createElement('canvas')
  c.width = c.height = 400
  c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 400, 400)
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85))
}

// Round photo, or the person's initials when there is no photo.
export const Avatar = ({ url, name, size }) => (
  url
    ? <img className="avatar photo" src={url} alt="" style={size ? { width: size, height: size } : undefined} />
    : <div className="avatar" style={size ? { width: size, height: size, fontSize: size / 2.8 } : undefined}>{initials(name)}</div>
)

// Temporary link to a file in the private 'photos' bucket ('' while loading or when there is none).
export function usePhotoUrl(path) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let live = true
    setUrl('')
    if (path) {
      supabase.storage.from('photos').createSignedUrl(path, 3600)
        .then(({ data }) => { if (live) setUrl(data?.signedUrl || '') })
    }
    return () => { live = false }
  }, [path])
  return url
}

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
  dashboard: <><rect x="3.5" y="3.5" width="7" height="9" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.5" /><rect x="3.5" y="15.5" width="7" height="5" rx="1.5" /></>,
  attendance: <><rect x="5" y="4.5" width="14" height="16.5" rx="2" /><path d="M9 4.5V3h6v1.5" /><path d="m9 13 2 2 4-4" /></>,
  briefcase: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8.5 7V5a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 15.5 5v2M3 12.5h18" /></>,
  leave: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4M9.5 15h5" /></>,
  calCheck: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /><path d="m9.5 15 1.8 1.8 3.4-3.4" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  history: <><path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>,
  home: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9v11.5h5V15h4v5.5h5V9" /></>,
  idCard: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="11" r="2" /><path d="M5.8 16c.5-1.5 1.7-2.3 3.2-2.3s2.7.8 3.2 2.3M14.5 10h4M14.5 13.5h3" /></>,
  userCheck: <><circle cx="9" cy="8" r="4" /><path d="M2 21c0-4 3.1-6.5 7-6.5s7 2.5 7 6.5" /><path d="m16 11 2 2 4-4" /></>,
  userX: <><circle cx="9" cy="8" r="4" /><path d="M2 21c0-4 3.1-6.5 7-6.5s7 2.5 7 6.5" /><path d="m17 8 4 4M21 8l-4 4" /></>,
  hourglass: <path d="M6 3h12M6 21h12M7 3v3.5a5 5 0 0 0 10 0V3M7 21v-3.5a5 5 0 0 1 10 0V21" />,
  timer: <><circle cx="12" cy="13.5" r="7.5" /><path d="M10 2.5h4M12 13.5V10M19 6.5 17.5 8" /></>,
  listTodo: <><rect x="3.5" y="4.5" width="5" height="5" rx="1" /><path d="m4 17 1.7 1.7L9 15.5M12.5 7h8M12.5 12h8M12.5 17h8" /></>,
  camera: <><path d="M4 8h3l2-3h6l2 3h3a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 8z" /><circle cx="12" cy="13.5" r="3.5" /></>,
  coffee: <><path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" /><path d="M17 10.5h1.5a2.5 2.5 0 0 1 0 5H17M8 2.5v3M12 2.5v3" /></>,
  halfDay: <><circle cx="12" cy="12" r="9" /><path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor" stroke="none" /></>,
  play: <><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5.5 3.5-5.5 3.5z" /></>,
  alarm: <><circle cx="12" cy="13" r="8" /><path d="M12 9v4.5M12 16.5h.01M5 3 2 6M19 3l3 3" /></>,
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
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null) // { text, ok }
  async function go(e) {
    e.preventDefault()
    if (pw.length < 6) return setMsg({ text: 'Use at least 6 characters' })
    if (pw !== pw2) return setMsg({ text: 'The two passwords do not match' })
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    setMsg(error ? { text: error.message } : { text: 'Password changed. Use it the next time you log in.', ok: true })
    if (!error) { setPw(''); setPw2('') }
  }
  return (
    <form onSubmit={go} className="card">
      <div className="card-head"><h3>Change password</h3></div>
      <div className="form-grid">
        <div>
          <label htmlFor="cp-new">New password</label>
          <input id="cp-new" type="password" minLength={6} placeholder="At least 6 characters" autoComplete="new-password"
            value={pw} onChange={(e) => setPw(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="cp-again">Confirm new password</label>
          <input id="cp-again" type="password" autoComplete="new-password"
            value={pw2} onChange={(e) => setPw2(e.target.value)} required />
        </div>
      </div>
      <button disabled={busy}>{busy ? 'Saving...' : 'Save password'}</button>
      {msg && <p className={msg.ok ? 'ok-text' : 'err'} style={{ marginBottom: 0 }}>{msg.text}</p>}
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
