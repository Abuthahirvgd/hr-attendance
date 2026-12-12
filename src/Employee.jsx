import { useEffect, useRef, useState } from 'react'
import { supabase, today, fmtTime, daysOfMonth, statusOf, isOff, calItem, calType, fmtClock, dayMap, byDate, calOrder, isUpcoming, UPCOMING_SHOWN, tagClass, workedHours, fmtHours, FULL_DAY_HOURS, HALF_DAY_HOURS } from './supabase.js'
import { ChangePassword, Icon, ManualTag, Tile, Avatar, squarePhoto, usePhotoUrl, CalEntries } from './Shared.jsx'
import { MyWork, STATUS, isOverdue } from './Work.jsx'

// [key, label, icon, sidebar group]
export const EMPLOYEE_TABS = [
  ['today', 'Today', 'home', 'General'],
  ['work', 'My work', 'briefcase', 'General'],
  ['history', 'History', 'history', 'General'],
  ['cal', 'Calendar', 'calendar', 'General'],
  ['leave', 'Leave', 'leave', 'Requests'],
  ['profile', 'Profile', 'idCard', 'Settings'],
]

export default function Employee({ me, tab, setTab, reloadProfile }) {
  return (
    <>
      {tab === 'today' && <Today me={me} go={setTab} />}
      {tab === 'work' && <MyWork me={me} />}
      {tab === 'history' && <History me={me} />}
      {tab === 'leave' && <Leave me={me} />}
      {tab === 'cal' && <Calendar />}
      {tab === 'profile' && <Profile me={me} reloadProfile={reloadProfile} />}
    </>
  )
}

function Calendar() {
  const [m, setM] = useState(today().slice(0, 7))
  const [rows, setRows] = useState([])
  const [sel, setSel] = useState(null)
  const days = daysOfMonth(m)
  const cal = dayMap(rows)
  const entries = byDate(rows)
  const list = sel ? entries[sel] || [] : []
  const describe = (c) => `${c.title || calType(c.type).label}${c.time ? ` at ${fmtClock(c.time)}` : ''}`

  useEffect(() => {
    setSel(null)
    ;(async () => {
      const { data } = await supabase.from('calendar_days').select('*').gte('date', days[0]).lte('date', days[days.length - 1])
      setRows(data || [])
    })()
  }, [m])

  return (
    <div className="card">
      <input type="month" value={m} onChange={(e) => setM(e.target.value)} />
      <p>Sundays are off by default unless marked as working. Tap a date to see all its meetings and events.</p>
      <div className="grid7">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => <div key={w}>{w}</div>)}
        {Array.from({ length: new Date(days[0] + 'T00:00:00').getDay() }, (_, i) => <div key={'b' + i} />)}
        {days.map((d) => {
          const off = isOff(d, cal)
          const list = entries[d] || []
          const cls = 'day ' + (off ? 'off' : list.length ? 'ev' : '') + (list.length ? '' : ' readonly') + (sel === d ? ' sel' : '')
          return (
            <div key={d} className={cls} onClick={() => setSel(list.length ? d : null)}
              aria-label={`${d}${list.length ? `, ${list.map(describe).join(', ')}` : off ? `, ${off}` : ''}`}>
              <b>{+d.slice(8)}</b>
              <CalEntries list={list} off={off} />
            </div>
          )
        })}
      </div>
      {sel && (
        <div style={{ marginTop: 16 }}>
          <h3>{new Date(sel + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h3>
          <ul className="cal-entries">
            {list.map((c) => (
              <li key={c.id}>
                <span className={'tag ' + calType(c.type).tone}>{calType(c.type).label}</span>
                <div className="grow">
                  <b>{c.title || calType(c.type).label}</b>
                  {c.time && <small>{fmtClock(c.time)}</small>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/* ---------------- Today: the employee's dashboard ---------------- */

const TZ = 'Asia/Kolkata'
const fmtDay = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const dayOffset = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: TZ })
function greeting() {
  const h = +new Date().toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: TZ })
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

// Month summary colors: each one is always shown with its label, never color alone.
const MONTH_SEG = [
  ['Present', 'var(--good)'],
  ['Half day', 'var(--warn)'],
  ['Leave', 'var(--info)'],
  ['Absent', 'var(--serious)'],
]

function Today({ me, go }) {
  const [d, setD] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null) // { text, ok }
  const video = useRef()
  const stream = useRef()

  const load = async () => {
    const t = today()
    const days = daysOfMonth(t.slice(0, 7))
    const [att, lv, cl, tk] = await Promise.all([
      supabase.from('attendance').select('*').eq('user_id', me.id).gte('date', days[0]).lte('date', t),
      supabase.from('leave_requests').select('*').eq('user_id', me.id).order('from_date'),
      supabase.from('calendar_days').select('*').gte('date', days[0]).lte('date', dayOffset(60)).order('date'),
      supabase.from('tasks').select('*').eq('assigned_to', me.id).neq('status', 'completed')
        .order('due_date', { ascending: true, nullsFirst: false }),
    ])
    const leaves = lv.data || []
    const cal = dayMap(cl.data)
    const am = Object.fromEntries((att.data || []).map((x) => [x.date, x]))
    const month = {}
    days.filter((x) => x <= t).forEach((x) => {
      const s = statusOf(x, am[x], leaves, cal)
      month[s] = (month[s] || 0) + 1
    })
    const approved = leaves.filter((l) => l.status === 'approved')
    const upcoming = [
      ...(cl.data || []).filter((c) => isUpcoming(c, t))
        .map(calItem),
      ...approved.filter((l) => l.from_date > t)
        .map((l) => ({ key: 'l' + l.id, date: l.from_date, title: `${l.type} leave`, sub: l.from_date === l.to_date ? 'Approved' : `Until ${fmtDay(l.to_date)}`, tone: 'info' })),
    ].sort(calOrder)

    setD({
      t, cal, month,
      upcoming: upcoming.slice(0, UPCOMING_SHOWN),
      upcomingMore: Math.max(0, upcoming.length - UPCOMING_SHOWN),
      rec: am[t] || null,
      tasks: tk.data || [],
      pending: leaves.filter((l) => l.status === 'pending').length,
      off: isOff(t, cal),
      onLeave: approved.find((l) => l.from_date <= t && t <= l.to_date),
    })
  }
  const stop = () => {
    stream.current?.getTracks().forEach((x) => x.stop())
    stream.current = null
    setOn(false)
  }
  useEffect(() => { load(); return stop }, [])
  useEffect(() => { if (on && video.current) video.current.srcObject = stream.current }, [on])

  // While checked in, tick every 30s so the worked time and progress bar stay current.
  const working = !!d?.rec && !d.rec.check_out
  useEffect(() => {
    if (!working) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(id)
  }, [working])

  async function start() {
    setMsg(null)
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      setOn(true)
    } catch {
      setMsg({ text: 'Camera is blocked. Allow camera access in your browser settings and try again.' })
    }
  }

  async function capture() {
    const v = video.current
    if (!v?.videoWidth) return setMsg({ text: 'Camera is not ready yet. Wait a second and try again.' })
    setBusy(true)
    setMsg(null)
    const c = document.createElement('canvas')
    c.width = 480
    c.height = Math.round((480 * v.videoHeight) / v.videoWidth)
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.7))
    const path = `${me.id}/${Date.now()}.jpg`
    const up = await supabase.storage.from('selfies').upload(path, blob, { contentType: 'image/jpeg' })
    if (up.error) { setMsg({ text: up.error.message }); setBusy(false); return }
    const { error } = await supabase.rpc('mark_attendance', { p_path: path })
    setMsg(error ? { text: error.message } : { text: 'Attendance marked', ok: true })
    stop()
    await load()
    setBusy(false)
  }

  async function out() {
    setBusy(true)
    const { error } = await supabase.rpc('check_out')
    setMsg(error ? { text: error.message } : { text: 'Checked out. See you tomorrow!', ok: true })
    await load()
    setBusy(false)
  }

  const dateLabel = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ })

  if (!d) {
    return (
      <>
        <div className="skeleton" style={{ height: 56, marginBottom: 18 }} />
        <div className="tiles">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 118 }} />)}</div>
        <div className="skeleton" style={{ height: 280 }} />
      </>
    )
  }

  const { rec, month, tasks } = d
  const target = d.cal[d.t]?.type === 'half-day' ? HALF_DAY_HOURS : FULL_DAY_HOURS
  const hours = rec ? (rec.check_out ? workedHours(rec) : Math.max(0, (now - new Date(rec.check_in)) / 36e5)) : null
  const pct = hours == null ? 0 : Math.min(100, Math.round((hours / target) * 100))
  const fullAt = rec && fmtTime(new Date(new Date(rec.check_in).getTime() + target * 36e5).toISOString())
  const todayStatus = statusOf(d.t, rec, d.onLeave ? [d.onLeave] : [], d.cal)
  const overdue = tasks.filter(isOverdue).length

  const n = (s) => month[s] || 0
  const counted = n('Present') + n('Half day') + n('Absent') + n('No check-out')
  const rate = counted ? Math.round(((n('Present') + n('Half day') / 2) / counted) * 100) : null
  const segTotal = MONTH_SEG.reduce((a, [k]) => a + n(k), 0)
  const firstName = (me.name || '').trim().split(/\s+/)[0]

  return (
    <>
      <div className="page-head">
        <div>
          <h2>{greeting()}{firstName ? `, ${firstName}` : ''}</h2>
          <p>{dateLabel}</p>
        </div>
        <button className="grey" onClick={() => go('history')}>View my history</button>
      </div>

      {d.onLeave
        ? <div className="banner"><Icon name="leave" /> You are on approved <b>{d.onLeave.type}</b> leave today.</div>
        : d.off
          ? <div className="banner"><Icon name="coffee" /> Today is a day off: <b>{d.off}</b></div>
          : d.cal[d.t]?.type === 'half-day' && <div className="banner"><Icon name="halfDay" /> Today is a half day{d.cal[d.t].title ? `: ${d.cal[d.t].title}` : ''}. {HALF_DAY_HOURS}h counts as a full day.</div>}

      <div className="tiles">
        <Tile tone="primary" icon="timer" value={fmtHours(hours)} label="Worked today"
          sub={rec ? (rec.check_out ? 'Checked out' : `${pct}% of ${target}h`) : 'Not checked in'} />
        <Tile tone="good" icon="calCheck" value={n('Present')} label="Present this month"
          sub={`${n('Half day')} half day${n('Half day') === 1 ? '' : 's'} · ${n('Leave')} on leave`} />
        <Tile tone={overdue ? 'bad' : 'info'} icon="listTodo" value={tasks.length} label="Open tasks"
          sub={overdue ? `${overdue} overdue` : 'None overdue'} onClick={() => go('work')} />
        <Tile tone="warn" icon="hourglass" value={d.pending} label="Leave requests" sub="Waiting for approval" onClick={() => go('leave')} />
      </div>

      <div className="dash-grid">
        <div className="card">
          <div className="card-head">
            <h3>Today's attendance</h3>
            <span className={todayStatus === 'Working' ? 'tag info' : tagClass(todayStatus)}>{todayStatus || '-'}</span>
          </div>

          {rec ? (
            <>
              <div className="legend" style={{ marginTop: 0 }}>
                <div><div className="k">Check in <ManualTag at={rec} which="check_in" /></div><div className="v">{fmtTime(rec.check_in)}</div></div>
                <div><div className="k">Check out <ManualTag at={rec} which="check_out" /></div><div className="v">{fmtTime(rec.check_out)}</div></div>
                <div><div className="k">Worked</div><div className="v">{fmtHours(hours)}</div></div>
              </div>
              <div className="progress-head">
                <span className="muted">{pct >= 100 ? 'Full day completed' : `${pct}% of a ${target}h day`}</span>
                {!rec.check_out && pct < 100 && <span className="muted">Full day at <b>{fullAt}</b></span>}
              </div>
              <div className="stack" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progress towards a full day">
                {pct > 0 && <span style={{ flexGrow: pct, background: pct >= 100 ? 'var(--good)' : 'var(--brand)' }} />}
                {pct < 100 && <span style={{ flexGrow: 100 - pct, background: 'transparent' }} />}
              </div>
              {!rec.check_out && (
                <div style={{ marginTop: 16 }}>
                  <button className="green" disabled={busy} onClick={out}>{busy ? 'Saving...' : 'Check out'}</button>
                </div>
              )}
            </>
          ) : (
            <>
              <p className="muted" style={{ marginTop: 0 }}>
                {d.onLeave || d.off
                  ? 'You don’t need to check in today, but you can if you are working.'
                  : 'You haven’t checked in yet. Take a selfie to mark your attendance.'}
              </p>
              {on && <video ref={video} autoPlay playsInline muted />}
              <div className="task-actions">
                {!on
                  ? <button className="with-icon" onClick={start}><Icon name="camera" size={16} /> Open camera</button>
                  : <>
                    <button disabled={busy} onClick={capture}>{busy ? 'Saving...' : 'Take selfie and mark attendance'}</button>
                    <button className="grey" disabled={busy} onClick={stop}>Cancel</button>
                  </>}
              </div>
            </>
          )}
          {msg && <p className={msg.ok ? 'ok-text' : 'err'}>{msg.text}</p>}
        </div>

        <div className="card">
          <div className="card-head">
            <h3>This month</h3>
            <span className="muted">{new Date().toLocaleDateString('en-IN', { month: 'long', timeZone: TZ })} so far</span>
          </div>
          <div className="rate">
            <b>{rate == null ? '—' : `${rate}%`}</b>
            <span className="muted">{rate == null ? 'No working days yet' : `attendance over ${counted} working day${counted === 1 ? '' : 's'}`}</span>
          </div>
          <div className="stack" role="img" aria-label={MONTH_SEG.map(([k]) => `${k}: ${n(k)}`).join(', ')}>
            {segTotal > 0 && MONTH_SEG.map(([k, c]) => n(k) > 0 && (
              <span key={k} style={{ flexGrow: n(k), background: c }} title={`${k}: ${n(k)}`} />
            ))}
          </div>
          <div className="legend four">
            {MONTH_SEG.map(([k, c]) => (
              <div key={k}>
                <div className="k"><span className="dot" style={{ background: c }} />{k}</div>
                <div className="v">{n(k)}</div>
              </div>
            ))}
          </div>
          {n('No check-out') > 0 && (
            <p className="err" style={{ marginBottom: 0 }}>
              {n('No check-out')} day{n('No check-out') === 1 ? '' : 's'} without a check-out this month.
            </p>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h3>My open tasks</h3>
            <button className="ghost sm" onClick={() => go('work')}>See all <Icon name="arrow" size={14} /></button>
          </div>
          {tasks.length === 0
            ? <div className="empty">No open tasks. Nice work!</div>
            : (
              <ul className="list">
                {tasks.slice(0, 4).map((t) => (
                  <li key={t.id}>
                    <div className="grow">
                      <b>{t.title}</b>
                      {isOverdue(t)
                        ? <small className="overdue">Due {fmtDay(t.due_date)} · Overdue</small>
                        : <small>{t.due_date ? `Due ${fmtDay(t.due_date)}` : 'No due date'}</small>}
                    </div>
                    <span className={'tag ' + STATUS[t.status][1]}>{STATUS[t.status][0]}</span>
                  </li>
                ))}
              </ul>
            )}
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Coming up</h3>
            <button className="ghost sm" onClick={() => go('cal')}>See All <Icon name="arrow" size={14} /></button>
          </div>
          {d.upcoming.length === 0
            ? <div className="empty">No holidays or leave in the next 60 days.</div>
            : (
              <ul className="list">
                {d.upcoming.map((u) => (
                  <li key={u.key}>
                    <div className="datebox">
                      <b>{+u.date.slice(8)}</b>
                      <small>{new Date(u.date + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short' })}</small>
                    </div>
                    <div className="grow">
                      <b>{u.title}</b>
                      <small>{u.date === d.t ? 'Today' : new Date(u.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long' })}{u.time ? ` · ${fmtClock(u.time)}` : ''}</small>
                    </div>
                    <span className={'tag ' + u.tone}>{u.sub}</span>
                  </li>
                ))}
              </ul>
            )}
          {d.upcomingMore > 0 && (
            <button className="ghost sm upcoming-more" onClick={() => go('cal')}>
              +{d.upcomingMore} more in the calendar <Icon name="arrow" size={14} />
            </button>
          )}
        </div>
      </div>
    </>
  )
}

function History({ me }) {
  const [m, setM] = useState(today().slice(0, 7))
  const [rows, setRows] = useState([])

  useEffect(() => {
    (async () => {
      const days = daysOfMonth(m)
      const [a, b] = [days[0], days[days.length - 1]]
      const [att, lv, cl] = await Promise.all([
        supabase.from('attendance').select('*').eq('user_id', me.id).gte('date', a).lte('date', b),
        supabase.from('leave_requests').select('*').eq('user_id', me.id),
        supabase.from('calendar_days').select('*').gte('date', a).lte('date', b),
      ])
      const cal = dayMap(cl.data)
      const am = Object.fromEntries((att.data || []).map((x) => [x.date, x]))
      setRows(days.map((d) => ({ d, at: am[d], st: statusOf(d, am[d], lv.data || [], cal) })))
    })()
  }, [m])

  const count = (s) => rows.filter((r) => r.st === s).length
  return (
    <div className="card">
      <input type="month" value={m} onChange={(e) => setM(e.target.value)} />
      <p>
        Present: <b>{count('Present')}</b> &nbsp; Half day: <b>{count('Half day')}</b> &nbsp;
        Absent: <b>{count('Absent')}</b> &nbsp; Leave: <b>{count('Leave')}</b>
        {count('No check-out') > 0 && <> &nbsp; No check-out: <b>{count('No check-out')}</b></>}
      </p>
      <div className="scroll">
        <table>
          <thead><tr><th>Date</th><th>Status</th><th>In</th><th>Out</th><th>Hours</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.d}>
                <td>{r.d.slice(8)}/{r.d.slice(5, 7)}</td>
                <td><span className={tagClass(r.st)}>{r.st || '-'}</span></td>
                <td>{fmtTime(r.at?.check_in)} <ManualTag at={r.at} which="check_in" /></td>
                <td>{fmtTime(r.at?.check_out)} <ManualTag at={r.at} which="check_out" /></td>
                <td>{fmtHours(workedHours(r.at))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Leave({ me }) {
  const blank = { from_date: today(), to_date: today(), type: 'Casual', reason: '' }
  const [list, setList] = useState([])
  const [f, setF] = useState(blank)
  const [msg, setMsg] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const load = async () => {
    const { data } = await supabase.from('leave_requests').select('*').eq('user_id', me.id).order('created_at', { ascending: false })
    setList(data || [])
  }
  useEffect(() => { load() }, [])

  async function submit(e) {
    e.preventDefault()
    if (f.to_date < f.from_date) return setMsg('The end date is before the start date')
    const { error } = await supabase.from('leave_requests').insert({ ...f, user_id: me.id })
    setMsg(error ? error.message : 'Leave request sent')
    if (!error) { setF(blank); load() }
  }

  return (
    <>
      <form className="card" onSubmit={submit}>
        <h3>Request leave</h3>
        <label>From</label><input type="date" value={f.from_date} onChange={set('from_date')} required />
        <label>To</label><input type="date" value={f.to_date} onChange={set('to_date')} required />
        <label>Type</label>
        <select value={f.type} onChange={set('type')}>
          <option>Casual</option><option>Sick</option><option>Earned</option><option>Other</option>
        </select>
        <label>Reason</label><textarea rows="2" value={f.reason} onChange={set('reason')} />
        <button>Send request</button>
        <p>{msg}</p>
      </form>
      <div className="card scroll">
        <h3>My requests</h3>
        {list.length === 0 && <p>No leave requests yet.</p>}
        <table>
          <tbody>
            {list.map((l) => (
              <tr key={l.id}>
                <td>{l.from_date} to {l.to_date}</td>
                <td>{l.type}</td>
                <td>
                  <span className={'tag ' + (l.status === 'approved' ? 'ok' : l.status === 'rejected' ? 'bad' : 'warn')}>{l.status}</span>
                  {l.status === 'rejected' && l.rejection_reason && <p><b>Admin note:</b> {l.rejection_reason}</p>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

const fmtLong = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '-')

// The employee's own profile. They can change their photo, name, email, phone, date of birth and
// password. Employee ID, department, designation and joining date are set by the admin.
function Profile({ me, reloadProfile }) {
  const photoUrl = usePhotoUrl(me.photo_path)
  const fileRef = useRef()
  const toForm = (p) => ({ name: p.name || '', email: p.email || '', phone: p.phone || '', dob: p.dob || '' })
  const [f, setF] = useState(toForm(me))
  const [busy, setBusy] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [msg, setMsg] = useState(null) // { text, ok }
  const [photoMsg, setPhotoMsg] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const changed = JSON.stringify(f) !== JSON.stringify(toForm(me))

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const { error } = await supabase.rpc('update_my_profile', {
      p_name: f.name, p_email: f.email, p_phone: f.phone, p_dob: f.dob || null,
    })
    if (!error) await reloadProfile()
    setBusy(false)
    setMsg(error ? { text: error.message } : { text: 'Your details were saved', ok: true })
  }

  // Photos are saved as soon as they are chosen or removed.
  async function pickFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) { setPhotoMsg({ text: 'Choose an image file (JPG or PNG).' }); return }
    setPhotoBusy(true)
    setPhotoMsg(null)
    try {
      const blob = await squarePhoto(file)
      const path = `${me.id}/${Date.now()}.jpg`
      const up = await supabase.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' })
      if (up.error) throw new Error(up.error.message)
      const { error } = await supabase.rpc('set_my_photo', { p_path: path })
      if (error) { await supabase.storage.from('photos').remove([path]); throw new Error(error.message) }
      if (me.photo_path) await supabase.storage.from('photos').remove([me.photo_path])
      await reloadProfile()
      setPhotoMsg({ text: 'Photo updated', ok: true })
    } catch (err) {
      setPhotoMsg({ text: err.message || 'That image could not be read. Try a JPG or PNG.' })
    }
    setPhotoBusy(false)
  }
  async function removePhoto() {
    setPhotoBusy(true)
    setPhotoMsg(null)
    const { error } = await supabase.rpc('set_my_photo', { p_path: null })
    if (!error && me.photo_path) await supabase.storage.from('photos').remove([me.photo_path])
    if (!error) await reloadProfile()
    setPhotoBusy(false)
    setPhotoMsg(error ? { text: error.message } : { text: 'Photo removed', ok: true })
  }

  return (
    <>
      <div className="card profile-head">
        <Avatar size={88} url={photoUrl} name={me.name} />
        <div className="grow">
          <h2>{me.name}</h2>
          <p className="muted">{me.employee_id}{me.designation ? ` · ${me.designation}` : ''}{me.department ? ` · ${me.department}` : ''}</p>
          <div className="task-actions">
            <button type="button" className="sm grey" disabled={photoBusy} onClick={() => fileRef.current?.click()}>
              {photoBusy ? 'Saving...' : me.photo_path ? 'Change photo' : 'Upload photo'}
            </button>
            {me.photo_path && <button type="button" className="sm grey danger-text" disabled={photoBusy} onClick={removePhoto}>Remove photo</button>}
            <input ref={fileRef} type="file" accept="image/*" onChange={pickFile} hidden aria-label="Profile photo" />
          </div>
          {photoMsg && <p className={photoMsg.ok ? 'ok-text' : 'err'} style={{ margin: '8px 0 0' }}>{photoMsg.text}</p>}
        </div>
      </div>

      <div className="dash-grid">
        <form className="card" onSubmit={save}>
          <div className="card-head"><h3>Personal details</h3></div>
          <div className="form-grid">
            <div className="full">
              <label htmlFor="pf-name">Full name</label>
              <input id="pf-name" value={f.name} onChange={set('name')} required />
            </div>
            <div>
              <label htmlFor="pf-email">Email</label>
              <input id="pf-email" type="email" placeholder="name@example.com" value={f.email} onChange={set('email')} />
            </div>
            <div>
              <label htmlFor="pf-phone">Phone</label>
              <input id="pf-phone" type="tel" value={f.phone} onChange={set('phone')} />
            </div>
            <div>
              <label htmlFor="pf-dob">Date of birth</label>
              <input id="pf-dob" type="date" max={today()} value={f.dob} onChange={set('dob')} />
            </div>
          </div>
          <div className="task-actions">
            <button disabled={busy || !changed}>{busy ? 'Saving...' : 'Save changes'}</button>
            {changed && !busy && <button type="button" className="grey" onClick={() => { setF(toForm(me)); setMsg(null) }}>Cancel</button>}
          </div>
          {msg && <p className={msg.ok ? 'ok-text' : 'err'} style={{ marginBottom: 0 }}>{msg.text}</p>}
        </form>

        <div className="card">
          <div className="card-head"><h3>Work details</h3></div>
          <div className="legend" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 0 }}>
            <div><div className="k">Employee ID</div><div className="v sm">{me.employee_id}</div></div>
            <div><div className="k">Joining date</div><div className="v sm">{fmtLong(me.joined_on)}</div></div>
            <div><div className="k">Department</div><div className="v sm">{me.department || '-'}</div></div>
            <div><div className="k">Designation</div><div className="v sm">{me.designation || '-'}</div></div>
          </div>
          <p className="muted" style={{ marginBottom: 0 }}>Only the admin can change these. Ask the admin if something is wrong.</p>
        </div>
      </div>

      <div style={{ marginTop: 16 }}><ChangePassword /></div>
    </>
  )
}
