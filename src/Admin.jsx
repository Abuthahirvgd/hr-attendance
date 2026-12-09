import { useEffect, useState } from 'react'
import { supabase, today, fmtTime, daysOfMonth, statusOf, isOff, tagClass, workedHours, fmtHours, toTimeInput, fromTimeInput, FULL_DAY_HOURS, HALF_DAY_HOURS } from './supabase.js'
import { Selfie, ChangePassword, Icon, Modal, ManualTag, Tile, initials } from './Shared.jsx'
import { AdminWork, STATUS, isOverdue } from './Work.jsx'

// [key, label, icon, sidebar group]
export const ADMIN_TABS = [
  ['dash', 'Dashboard', 'grid', 'General'],
  ['att', 'Attendance', 'check', 'General'],
  ['cal', 'Calendar', 'calendar', 'General'],
  ['emp', 'Employees', 'users', 'Management'],
  ['work', 'Work', 'clipboard', 'Management'],
  ['leave', 'Leaves', 'plane', 'Management'],
  ['me', 'Account', 'lock', 'Settings'],
]

export default function Admin({ tab, setTab }) {
  return (
    <>
      {tab === 'dash' && <Dash go={setTab} />}
      {tab === 'att' && <Attendance />}
      {tab === 'emp' && <Employees />}
      {tab === 'work' && <AdminWork />}
      {tab === 'leave' && <Leaves />}
      {tab === 'cal' && <Calendar />}
      {tab === 'me' && <ChangePassword />}
    </>
  )
}

const asMap = (rows) => Object.fromEntries((rows || []).map((x) => [x.date, x]))

const TZ = 'Asia/Kolkata'
const dayOffset = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: TZ })

const pctOf = (a, b) => (b ? Math.round((a / b) * 100) : null)
// Calendar date (India time) of a timestamp: '2026-12-09T20:00:00Z' -> '2026-12-10'
const istDate = (ts) => new Date(ts).toLocaleDateString('en-CA', { timeZone: TZ })

// Work status colors: each one is always shown with its label, never color alone.
const WORK_SEG = [
  ['done', 'Completed', 'var(--good)'],
  ['inProgress', 'In progress', 'var(--info)'],
  ['notStarted', 'Not started', 'var(--warn)'],
]

function greeting() {
  const h = +new Date().toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' })
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

function Dash({ go }) {
  const [s, setS] = useState(null)
  useEffect(() => {
    (async () => {
      const t = today()
      const first = t.slice(0, 8) + '01'
      const [e, a, l, c, tk, dn] = await Promise.all([
        supabase.from('profiles').select('id,name,employee_id,designation').eq('role', 'employee').eq('active', true),
        supabase.from('attendance').select('user_id,check_in,check_out').eq('date', t),
        supabase.from('leave_requests').select('*, profiles(employee_id,name)').in('status', ['pending', 'approved']).order('created_at', { ascending: false }),
        supabase.from('calendar_days').select('*').gte('date', first).lte('date', dayOffset(60)).order('date'),
        supabase.from('tasks').select('id,title,assigned_to,status,priority,due_date,created_at').neq('status', 'completed'),
        supabase.from('tasks').select('id,assigned_to,due_date,completed_at').eq('status', 'completed')
          .gte('completed_at', new Date(first + 'T00:00:00+05:30').toISOString()),
      ])
      const emps = e.data || []
      const people = Object.fromEntries(emps.map((p) => [p.id, p]))
      const leaves = l.data || []
      const approved = leaves.filter((x) => x.status === 'approved')
      const cal = asMap(c.data)
      const total = emps.length
      const present = (a.data || []).length
      const onLeaveList = approved.filter((x) => x.from_date <= t && t <= x.to_date)
      const onLeave = onLeaveList.length
      const off = isOff(t, cal)

      // Team performance on work: tasks completed this month, open and overdue tasks, and
      // how many of the completed ones (that had a due date) were finished on or before it.
      const open = tk.data || []
      const done = dn.data || []
      const onTime = (x) => x.due_date && istDate(x.completed_at) <= x.due_date
      const team = {
        done: done.length,
        inProgress: open.filter((x) => x.status === 'in_progress').length,
        notStarted: open.filter((x) => x.status === 'assigned').length,
        onTime: pctOf(done.filter(onTime).length, done.filter((x) => x.due_date).length),
      }
      const perf = emps.map((p) => {
        const mineDone = done.filter((x) => x.assigned_to === p.id)
        const mineOpen = open.filter((x) => x.assigned_to === p.id)
        return {
          p,
          done: mineDone.length,
          open: mineOpen.length,
          overdue: mineOpen.filter(isOverdue).length,
          share: pctOf(mineDone.length, mineDone.length + mineOpen.length),
          onTime: pctOf(mineDone.filter(onTime).length, mineDone.filter((x) => x.due_date).length),
        }
      }).sort((x, y) => y.done - x.done || x.overdue - y.overdue || y.open - x.open || (x.p.name || '').localeCompare(y.p.name || ''))

      // Coming up: holidays / half days from the calendar, plus approved leave starting later.
      const upcoming = [
        ...(c.data || []).filter((x) => x.date > t && x.type !== 'working')
          .map((x) => ({ key: 'c' + x.date, date: x.date, title: x.title || 'Holiday', sub: x.type === 'half-day' ? 'Half day' : 'Holiday', tone: 'warn' })),
        ...approved.filter((x) => x.from_date > t)
          .map((x) => ({ key: 'l' + x.id, date: x.from_date, title: `${x.profiles?.name || 'Unknown'} · ${x.type} leave`, sub: x.from_date === x.to_date ? '1 day' : `Until ${fmtDay(x.to_date)}`, tone: 'info' })),
      ].sort((x, y) => x.date.localeCompare(y.date)).slice(0, 6)

      // Open work: tasks with a due date first (overdue, then soonest), then the newest without one.
      const work = [
        ...open.filter((x) => x.due_date).sort((x, y) => x.due_date.localeCompare(y.due_date)),
        ...open.filter((x) => !x.due_date).sort((x, y) => (y.created_at || '').localeCompare(x.created_at || '')),
      ].slice(0, 5).map((x) => ({ ...x, p: people[x.assigned_to] }))

      setS({
        total, present, onLeave, off, perf, upcoming, work,
        openTasks: open.length,
        overdueTasks: open.filter(isOverdue).length,
        team,
        pendingList: leaves.filter((x) => x.status === 'pending'),
        checkedOut: (a.data || []).filter((x) => x.check_out).length,
        absent: off ? 0 : Math.max(0, total - present - onLeave),
      })
    })()
  }, [])

  const dateLabel = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })

  if (!s) {
    return (
      <>
        <div className="skeleton" style={{ height: 56, marginBottom: 18 }} />
        <div className="tiles">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton" style={{ height: 118 }} />)}</div>
        <div className="skeleton" style={{ height: 240 }} />
      </>
    )
  }

  const monthLabel = new Date().toLocaleDateString('en-IN', { month: 'long', timeZone: TZ })
  const segTotal = WORK_SEG.reduce((n, [k]) => n + s.team[k], 0)

  return (
    <>
      <div className="page-head">
        <div>
          <h2>{greeting()}, Admin</h2>
          <p>{dateLabel}</p>
        </div>
        <button className="grey" onClick={() => go('att')}>View today's attendance</button>
      </div>

      {s.off && (
        <div className="banner"><Icon name="sun" /> Today is a day off: <b>{s.off}</b></div>
      )}

      <div className="tiles">
        <Tile tone="primary" icon="users" value={s.total} label="Active employees" sub="On the payroll today" />
        <Tile tone="good" icon="check" value={s.present} label="Present today" sub={`${s.checkedOut} checked out`} />
        <Tile tone="warn" icon="plane" value={s.onLeave} label="On leave" sub="Approved leave today" />
        <Tile tone="bad" icon="alert" value={s.absent} label="Not marked yet" sub={s.off ? 'Day off' : 'Yet to check in'} />
        <Tile tone="info" icon="inbox" value={s.pendingList.length} label="Leave requests" sub="Waiting for decision" onClick={() => go('leave')} />
      </div>

      <div className="dash-grid">
        <div className="card">
          <div className="card-head">
            <h3>Team performance</h3>
            <span className="muted">Work · {monthLabel}</span>
          </div>
          <div className="perf-sum">
            <div className="rate">
              <b>{s.team.done}</b>
              <span className="muted">task{s.team.done === 1 ? '' : 's'} completed</span>
            </div>
            <div className="rate">
              <b>{s.team.onTime == null ? '—' : `${s.team.onTime}%`}</b>
              <span className="muted">on time</span>
            </div>
          </div>
          <div className="stack" role="img" aria-label={WORK_SEG.map(([k, l]) => `${l}: ${s.team[k]}`).join(', ')}>
            {segTotal > 0 && WORK_SEG.map(([k, l, c]) => s.team[k] > 0 && (
              <span key={k} style={{ flexGrow: s.team[k], background: c }} title={`${l}: ${s.team[k]}`} />
            ))}
          </div>
          <div className="legend" style={{ marginBottom: 14 }}>
            {WORK_SEG.map(([k, l, c]) => (
              <div key={k}>
                <div className="k"><span className="dot" style={{ background: c }} />{l}</div>
                <div className="v">{s.team[k]}</div>
              </div>
            ))}
          </div>
          {s.perf.length === 0
            ? <div className="empty">No active employees yet.</div>
            : (
              <ul className="list">
                {s.perf.slice(0, 5).map((r) => (
                  <li key={r.p.id}>
                    <div className="avatar">{initials(r.p.name)}</div>
                    <div className="grow">
                      <b>{r.p.name}</b>
                      <small>
                        {r.open} open
                        {r.overdue > 0 && <> · <span className="overdue">{r.overdue} overdue</span></>}
                        {r.onTime != null && ` · ${r.onTime}% on time`}
                      </small>
                      <div className="meter" role="img" aria-label={`${r.done} of ${r.done + r.open} tasks completed`}>
                        <span style={{ width: `${r.share ?? 0}%`, background: 'var(--good)' }} />
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <b style={{ fontSize: 14 }}>{r.done}</b>
                      <div className="muted">completed</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          {s.perf.length > 5 && (
            <button className="ghost sm" style={{ marginTop: 10 }} onClick={() => go('work')}>
              {s.perf.length - 5} more employee{s.perf.length - 5 === 1 ? '' : 's'} <Icon name="arrow" size={14} />
            </button>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Upcoming deadlines</h3>
            <button className="ghost sm" onClick={() => go('work')}>All work <Icon name="arrow" size={14} /></button>
          </div>
          <p className="muted" style={{ margin: '-6px 0 14px' }}>
            {s.openTasks} open task{s.openTasks === 1 ? '' : 's'}
            {s.overdueTasks > 0 && <> · <span className="overdue">{s.overdueTasks} overdue</span></>}
          </p>
          {s.work.length === 0
            ? <div className="empty">No open work. Everything is done.</div>
            : (
              <ul className="list">
                {s.work.map((w) => (
                  <li key={w.id}>
                    <div className="avatar">{initials(w.p?.name)}</div>
                    <div className="grow">
                      <b>{w.title}</b>
                      <small>
                        {w.p?.name || 'Unassigned'} · <span className={isOverdue(w) ? 'overdue' : ''}>{dueLabel(w.due_date)}</span>
                      </small>
                    </div>
                    <span className={'tag ' + (STATUS[w.status]?.[1] || '')}>{STATUS[w.status]?.[0] || w.status}</span>
                  </li>
                ))}
              </ul>
            )}
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Pending leave requests</h3>
            <button className="ghost sm" onClick={() => go('leave')}>Review all <Icon name="arrow" size={14} /></button>
          </div>
          {s.pendingList.length === 0
            ? <div className="empty">All caught up — no requests waiting.</div>
            : (
              <ul className="list">
                {s.pendingList.slice(0, 4).map((l) => (
                  <li key={l.id}>
                    <div className="avatar">{initials(l.profiles?.name)}</div>
                    <div className="grow">
                      <b>{l.profiles?.name || 'Unknown'}</b>
                      <small>{l.type} · {fmtRange(l.from_date, l.to_date)}</small>
                    </div>
                    <span className="tag warn">Pending</span>
                  </li>
                ))}
              </ul>
            )}
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Coming up</h3>
            <button className="ghost sm" onClick={() => go('cal')}>Calendar <Icon name="arrow" size={14} /></button>
          </div>
          {s.upcoming.length === 0
            ? <div className="empty">No holidays or leave in the next 60 days.</div>
            : (
              <ul className="list">
                {s.upcoming.map((u) => (
                  <li key={u.key}>
                    <div className="datebox">
                      <b>{+u.date.slice(8)}</b>
                      <small>{new Date(u.date + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short' })}</small>
                    </div>
                    <div className="grow">
                      <b>{u.title}</b>
                      <small>{new Date(u.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long' })}</small>
                    </div>
                    <span className={'tag ' + u.tone}>{u.sub}</span>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </div>
    </>
  )
}

const fmtDay = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
// '2026-12-12' -> 'Due in 3 days', 'Due today', 'Overdue by 2 days', ...
function dueLabel(d) {
  if (!d) return 'No due date'
  const n = Math.round((new Date(d + 'T00:00:00') - new Date(today() + 'T00:00:00')) / 864e5)
  if (n < 0) return `Overdue by ${-n} day${n === -1 ? '' : 's'}`
  if (n === 0) return 'Due today'
  if (n === 1) return 'Due tomorrow'
  if (n <= 7) return `Due in ${n} days`
  return `Due ${fmtDay(d)}`
}
const fmtRange = (a, b) => (!b || a === b ? fmtDay(a) : `${fmtDay(a)} – ${fmtDay(b)}`)

// Attendance filters: [key, label, test]
const ATT_FILTERS = [
  ['all', 'All', () => true],
  ['missing-out', 'No check-out', (r) => !!r.at && !r.at.check_out],
  ['not-marked', 'Not checked in', (r) => !r.at && (r.st === 'Not marked' || r.st === 'Absent')],
  ['manual', 'Entered by admin', (r) => !!(r.at?.check_in_by_admin || r.at?.check_out_by_admin)],
]

function Attendance() {
  const [d, setD] = useState(today())
  const [rows, setRows] = useState(null)
  const [off, setOff] = useState(null)
  const [filter, setFilter] = useState('all')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null) // the row being edited
  const [notice, setNotice] = useState('')

  async function load() {
    const [e, a, l, c] = await Promise.all([
      supabase.from('profiles').select('*').eq('role', 'employee').eq('active', true).order('employee_id'),
      supabase.from('attendance').select('*').eq('date', d),
      supabase.from('leave_requests').select('*').eq('status', 'approved').lte('from_date', d).gte('to_date', d),
      supabase.from('calendar_days').select('*').eq('date', d),
    ])
    const cal = asMap(c.data)
    setOff(isOff(d, cal))
    setRows((e.data || []).map((p) => {
      const at = (a.data || []).find((x) => x.user_id === p.id)
      return { p, at, st: statusOf(d, at, (l.data || []).filter((x) => x.user_id === p.id), cal) }
    }))
  }
  useEffect(() => { setRows(null); setNotice(''); load() }, [d])

  const term = q.trim().toLowerCase()
  const test = ATT_FILTERS.find(([k]) => k === filter)[2]
  const shown = (rows || []).filter((r) => test(r) && (!term || [r.p.name, r.p.employee_id].some((v) => (v || '').toLowerCase().includes(term))))

  return (
    <>
      <div className="toolbar">
        <input type="date" aria-label="Date" value={d} max={today()} onChange={(e) => e.target.value && setD(e.target.value)} style={{ width: 'auto', margin: 0 }} />
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="Search by name or employee ID" aria-label="Search employees" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {off && <div className="banner"><Icon name="sun" /> {fmtDate(d)} is a day off: <b>{off}</b></div>}
      {notice && <div className="notice"><Icon name="check" size={16} /> {notice}</div>}

      <div className="seg" role="group" aria-label="Show">
        {ATT_FILTERS.map(([k, l, f]) => (
          <button key={k} className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {l}<span className="count">{(rows || []).filter(f).length}</span>
          </button>
        ))}
      </div>

      {editing && (
        <AttendanceEditor row={editing} date={d} onClose={() => setEditing(null)}
          onSaved={() => { setNotice(`Attendance for ${editing.p.name} on ${fmtDate(d)} was saved`); setEditing(null); load() }} />
      )}

      <div className="card scroll">
        {!rows ? <div className="skeleton" style={{ height: 200 }} /> : (
          <table>
            <thead><tr><th>ID</th><th>Name</th><th>Status</th><th>In</th><th>Out</th><th>Hours</th><th>Selfie</th><th></th></tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={8} className="empty">No employees match.</td></tr>}
              {shown.map((r) => {
                const { p, at, st } = r
                return (
                  <tr key={p.id}>
                    <td>{p.employee_id}</td><td>{p.name}</td>
                    <td><span className={st === 'Working' ? 'tag info' : tagClass(st)}>{st || '-'}</span></td>
                    <td>{fmtTime(at?.check_in)} <ManualTag at={at} which="check_in" /></td>
                    <td>{fmtTime(at?.check_out)} <ManualTag at={at} which="check_out" /></td>
                    <td>{fmtHours(workedHours(at))}</td>
                    <td><Selfie path={at?.selfie_path} /></td>
                    <td className="row-actions">
                      <button className="grey sm with-icon" onClick={() => setEditing(r)}>
                        <Icon name={at ? 'edit' : 'plus'} size={14} /> {at ? 'Edit time' : 'Add time'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}

// '18:30' -> '6:30 PM', so the admin sees AM/PM clearly whatever the time box shows.
const fmt12 = (hhmm) => {
  if (!hhmm) return ''
  const h = +hhmm.slice(0, 2)
  return `${h % 12 || 12}:${hhmm.slice(3, 5)} ${h < 12 ? 'AM' : 'PM'}`
}

const REASONS = ['Forgot to check in', 'Forgot to check out', 'Camera or app problem', 'Field or client visit', 'Time correction']

// Pop-up where the admin enters or corrects one employee's times for one day.
function AttendanceEditor({ row, date, onClose, onSaved }) {
  const { p, at } = row
  const [inT, setInT] = useState(toTimeInput(at?.check_in))
  const [outT, setOutT] = useState(toTimeInput(at?.check_out))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [log, setLog] = useState(null)

  // Change history for this employee and day, with the admin's name.
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('attendance_edits').select('*').eq('user_id', p.id).eq('date', date).order('edited_at', { ascending: false })
      const ids = [...new Set((data || []).map((x) => x.edited_by).filter(Boolean))]
      const names = ids.length ? (await supabase.from('profiles').select('id,name').in('id', ids)).data || [] : []
      const byId = Object.fromEntries(names.map((x) => [x.id, x.name]))
      setLog((data || []).map((x) => ({ ...x, editor: byId[x.edited_by] || 'Admin' })))
    })()
  }, [])

  // The time box holds only minutes; if a time was not changed, send the saved one (with its seconds)
  // so an untouched selfie time is not rewritten or marked as manual.
  const inSame = !!at && inT === toTimeInput(at.check_in)
  const outSame = !!at && outT === toTimeInput(at.check_out)
  const inIso = inSame ? at.check_in : fromTimeInput(date, inT)
  const outIso = outSame ? at.check_out : fromTimeInput(date, outT)
  const outBeforeIn = !!(inIso && outIso) && new Date(outIso) <= new Date(inIso)
  const preview = inIso && outIso && !outBeforeIn ? workedHours({ check_in: inIso, check_out: outIso }) : null
  const removingOut = at?.check_out && !outT
  const unchanged = inSame && outSame
  // Common slip on 12-hour pickers: 6:30 typed as AM when it meant PM. Offer the PM time if that fixes it.
  const pmFix = outBeforeIn && +outT.slice(0, 2) < 12 ? `${String(+outT.slice(0, 2) + 12).padStart(2, '0')}${outT.slice(2)}` : null
  const pmFixOk = pmFix && fromTimeInput(date, pmFix) > fromTimeInput(date, inT)

  const change = (setter) => (e) => { setter(e.target.value); setErr('') }

  async function save(e) {
    e.preventDefault()
    setErr('')
    if (!inT) return setErr('Enter the check-in time')
    if (outBeforeIn) return setErr(`Check-out (${fmt12(outT)}) must be after check-in (${fmt12(inT)}).`)
    if (!reason.trim()) return setErr('Enter a reason for the change')
    setBusy(true)
    const { error } = await supabase.rpc('admin_set_attendance', { p_user: p.id, p_date: date, p_in: inIso, p_out: outIso, p_reason: reason.trim() })
    setBusy(false)
    if (error) setErr(error.message)
    else onSaved()
  }

  return (
    <Modal title={`${at ? 'Edit' : 'Add'} attendance: ${p.name}`} onClose={onClose}>
      <form onSubmit={save}>
        <p className="muted" style={{ marginTop: 0 }}>
          {p.employee_id} · {fmtDate(date)}{at?.selfie_path ? ' · checked in with selfie' : at ? '' : ' · no check-in recorded'}
        </p>
        <div className="form-grid">
          <div>
            <label htmlFor="ae-in">Check-in time</label>
            <input id="ae-in" type="time" value={inT} onChange={change(setInT)} required autoFocus />
          </div>
          <div>
            <label htmlFor="ae-out">Check-out time</label>
            <input id="ae-out" type="time" value={outT} onChange={change(setOutT)} aria-invalid={outBeforeIn} />
          </div>
        </div>
        {outBeforeIn ? (
          <p className="err" style={{ marginTop: -4 }}>
            Check-out {fmt12(outT)} is before check-in {fmt12(inT)}.
            {pmFixOk && <> Did you mean <button type="button" className="ghost sm" onClick={() => { setOutT(pmFix); setErr('') }}>{fmt12(pmFix)}</button>?</>}
          </p>
        ) : (
          <p className="muted" style={{ marginTop: -4 }}>
            {preview != null
              ? <>{fmt12(inT)} to {fmt12(outT)} · Worked: <b>{fmtHours(preview)}</b> ({FULL_DAY_HOURS}h is a full day, {HALF_DAY_HOURS}h a half day)</>
              : 'Leave check-out empty if the employee is still working.'}
          </p>
        )}
        {removingOut && <p className="err">The saved check-out time will be removed.</p>}

        <label htmlFor="ae-reason">Reason</label>
        <div className="chips">
          {REASONS.map((r) => (
            <button type="button" key={r} className={'chip' + (reason === r ? ' on' : '')} onClick={() => setReason(r)}>{r}</button>
          ))}
        </div>
        <textarea id="ae-reason" rows={2} placeholder="Why are you entering this time?" value={reason} onChange={(e) => setReason(e.target.value)} required />
        <p className="muted" style={{ marginTop: -6 }}>The times are marked as entered by admin. The employee can see the reason.</p>

        {err && <p className="err">{err}</p>}
        <div className="modal-actions">
          <button type="button" className="grey" onClick={onClose} disabled={busy}>Cancel</button>
          <button disabled={busy || unchanged}>{busy ? 'Saving...' : 'Save'}</button>
        </div>
      </form>

      {log?.length > 0 && (
        <div className="edit-log">
          <h3>Change history</h3>
          <ul className="list">
            {log.map((x) => (
              <li key={x.id}>
                <div className="grow">
                  <b>
                    {x.old_check_in ? `${fmtTime(x.old_check_in)} – ${fmtTime(x.old_check_out)}` : 'No record'} → {fmtTime(x.new_check_in)} – {fmtTime(x.new_check_out)}
                  </b>
                  <small>{x.reason} · {x.editor}, {new Date(x.edited_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  )
}

const fmtDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '-')

function Employees() {
  const blank = { employee_id: '', name: '', department: '', designation: '', phone: '', dob: '', joined_on: today(), password: '' }
  const [list, setList] = useState([])
  const [f, setF] = useState(blank)
  const [editing, setEditing] = useState(null) // the employee being edited, or null when adding
  const [msg, setMsg] = useState('')
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const term = q.trim().toLowerCase()
  const shown = term
    ? list.filter((p) => [p.name, p.employee_id, p.designation, p.department].some((v) => (v || '').toLowerCase().includes(term)))
    : list
  const departments = [...new Set(list.map((p) => p.department).filter(Boolean))].sort()

  function openAdd() { setEditing(null); setF(blank); setMsg(''); setNotice(''); setOpen(true) }
  function openEdit(p) {
    setEditing(p)
    setF({
      employee_id: p.employee_id, name: p.name, department: p.department || '', designation: p.designation || '',
      phone: p.phone || '', dob: p.dob || '', joined_on: p.joined_on || '', password: '',
    })
    setMsg(''); setNotice(''); setOpen(true)
  }
  function closeForm() { if (!busy) setOpen(false) }

  const load = async () => {
    const { data } = await supabase.from('profiles').select('*').eq('role', 'employee').order('employee_id')
    setList(data || [])
  }
  useEffect(() => { load() }, [])

  async function api(body) {
    const { data: { session } } = await supabase.auth.getSession()
    try {
      const r = await fetch('/api/admin-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(body),
      })
      return await r.json()
    } catch {
      return { error: 'Server function not reachable. It only works on the deployed Vercel site (see Detail.md).' }
    }
  }
  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setMsg('')
    const r = await api(editing ? { action: 'update', id: editing.id, ...f } : { action: 'create', ...f })
    setBusy(false)
    if (r.error) { setMsg(r.error); return }
    const who = `${f.name} (${f.employee_id.trim().toUpperCase()})`
    setNotice(editing ? `${who} was updated${f.password ? ', including the password' : ''}` : `${who} was added`)
    setF(blank)
    setOpen(false)
    load()
  }
  async function toggle(p) {
    await supabase.from('profiles').update({ active: !p.active }).eq('id', p.id)
    load()
  }

  return (
    <>
      <div className="toolbar">
        <div className="search">
          <Icon name="search" size={16} />
          <input
            type="search"
            placeholder="Search by name, employee ID, department or position"
            aria-label="Search employees"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <button className="with-icon" onClick={openAdd}><Icon name="plus" size={16} /> Add employee</button>
      </div>

      {notice && <div className="notice"><Icon name="check" size={16} /> {notice}</div>}

      {open && (
        <Modal title={editing ? `Edit employee: ${editing.name}` : 'Add employee'} onClose={closeForm}>
          <form onSubmit={save}>
            <div className="form-grid">
              <div>
                <label htmlFor="ne-id">Employee ID</label>
                <input id="ne-id" placeholder="e.g. EMP001" value={f.employee_id} onChange={set('employee_id')} required autoFocus />
              </div>
              <div>
                <label htmlFor="ne-name">Full name</label>
                <input id="ne-name" value={f.name} onChange={set('name')} required />
              </div>
              <div>
                <label htmlFor="ne-dept">Department</label>
                <input id="ne-dept" list="dept-list" placeholder="e.g. Development" value={f.department} onChange={set('department')} />
                <datalist id="dept-list">{departments.map((d) => <option key={d} value={d} />)}</datalist>
              </div>
              <div>
                <label htmlFor="ne-des">Designation</label>
                <input id="ne-des" value={f.designation} onChange={set('designation')} />
              </div>
              <div>
                <label htmlFor="ne-dob">Date of birth</label>
                <input id="ne-dob" type="date" max={today()} value={f.dob} onChange={set('dob')} />
              </div>
              <div>
                <label htmlFor="ne-join">Joining date</label>
                <input id="ne-join" type="date" value={f.joined_on} onChange={set('joined_on')} />
              </div>
              <div>
                <label htmlFor="ne-phone">Phone</label>
                <input id="ne-phone" type="tel" value={f.phone} onChange={set('phone')} />
              </div>
              <div>
                <label htmlFor="ne-pw">{editing ? 'New password' : 'Password'}</label>
                <input id="ne-pw" minLength={6} value={f.password} onChange={set('password')} required={!editing}
                  placeholder={editing ? 'Leave blank to keep current' : 'At least 6 characters'} autoComplete="new-password" />
              </div>
            </div>
            {editing && f.employee_id.trim().toUpperCase() !== editing.employee_id && (
              <p className="muted">Changing the Employee ID also changes the ID this employee logs in with.</p>
            )}
            {msg && <p className="err">{msg}</p>}
            <div className="modal-actions">
              <button type="button" className="grey" onClick={closeForm} disabled={busy}>Cancel</button>
              <button disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Create employee'}</button>
            </div>
          </form>
        </Modal>
      )}

      <div className="card scroll">
        <div className="card-head">
          <h3>Employees</h3>
          <span className="muted">{term ? `${shown.length} of ${list.length}` : `${list.length} total`}</span>
        </div>
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Department</th><th>Designation</th><th>Phone</th><th>Date of birth</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={8} className="empty">{term ? `No employees match "${q.trim()}".` : 'No employees yet. Use "Add employee" to create one.'}</td></tr>
            )}
            {shown.map((p) => (
              <tr key={p.id}>
                <td>{p.employee_id}</td><td>{p.name}</td><td>{p.department || '-'}</td><td>{p.designation || '-'}</td>
                <td>{p.phone || '-'}</td><td>{fmtDate(p.dob)}</td>
                <td><span className={'tag ' + (p.active ? 'ok' : 'bad')}>{p.active ? 'Active' : 'Disabled'}</span></td>
                <td>
                  <button className="sm grey" onClick={() => openEdit(p)}>Edit</button>{' '}
                  <button className={'sm ' + (p.active ? 'grey danger-text' : 'green')} onClick={() => toggle(p)}>{p.active ? 'Disable' : 'Enable'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

const LEAVE_STATUS = { pending: ['Pending', 'warn'], approved: ['Approved', 'ok'], rejected: ['Rejected', 'bad'] }
const leaveDays = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5) + 1

function Leaves() {
  const [list, setList] = useState(null)
  const [flt, setFlt] = useState('pending')
  const [rejecting, setRejecting] = useState(null) // the request being rejected (opens the reason dialog)
  const [rejectReason, setRejectReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const load = async () => {
    const { data, error } = await supabase.from('leave_requests')
      .select('*, profiles(employee_id,name,designation)').order('created_at', { ascending: false })
    if (error) setMsg(error.message)
    setList(data || [])
  }
  useEffect(() => { load() }, [])

  async function decide(l, status, reason = null) {
    setBusy(true)
    const { error } = await supabase.from('leave_requests').update({
      status,
      reviewed_at: new Date().toISOString(),
      rejection_reason: status === 'rejected' ? reason : null,
    }).eq('id', l.id)
    setBusy(false)
    if (error) { setMsg(error.message); return }
    setMsg('')
    setRejecting(null)
    setRejectReason('')
    load()
  }

  if (!list) return <div className="skeleton" style={{ height: 200 }} />
  const count = (s) => (s === 'all' ? list.length : list.filter((l) => l.status === s).length)
  const shown = flt === 'all' ? list : list.filter((l) => l.status === flt)

  return (
    <>
      <div className="seg" role="group" aria-label="Show">
        {[['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']].map(([k, l]) => (
          <button key={k} className={flt === k ? 'on' : ''} aria-pressed={flt === k} onClick={() => setFlt(k)}>
            {l} <span className="count">{count(k)}</span>
          </button>
        ))}
      </div>

      {msg && !rejecting && <p className="err">{msg}</p>}

      {shown.length === 0 && (
        <div className="card empty">
          {flt === 'pending' ? 'All caught up — no leave requests waiting for a decision.' : 'No leave requests here.'}
        </div>
      )}

      <div className="leave-list">
        {shown.map((l) => {
          const days = leaveDays(l.from_date, l.to_date)
          return (
            <div key={l.id} className="leave">
              <div className="leave-who">
                <div className="avatar">{initials(l.profiles?.name)}</div>
                <div>
                  <b>{l.profiles?.name || 'Unknown'}</b>
                  <div className="muted">{l.profiles?.employee_id}{l.profiles?.designation ? ` · ${l.profiles.designation}` : ''}</div>
                </div>
              </div>

              <div className="leave-body">
                <div className="leave-when">
                  <b>{fmtDate(l.from_date)}{l.to_date !== l.from_date && <> – {fmtDate(l.to_date)}</>}</b>
                  <span className="muted">{days} day{days > 1 ? 's' : ''}</span>
                </div>
                <div className="leave-reason">
                  <span className="tag">{l.type}</span>
                  {l.reason && <span>{l.reason}</span>}
                </div>
                <div className="muted">Requested {new Date(l.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })}</div>
                {l.status === 'rejected' && l.rejection_reason && (
                  <p className="leave-note"><b>Rejection note:</b> {l.rejection_reason}</p>
                )}
              </div>

              <div className="leave-actions">
                {l.status === 'pending' ? (
                  <>
                    <button className="sm green" disabled={busy} onClick={() => decide(l, 'approved')}>Approve</button>
                    <button className="sm grey danger-text" disabled={busy}
                      onClick={() => { setRejecting(l); setRejectReason(''); setMsg('') }}>Reject</button>
                  </>
                ) : (
                  <span className={'tag ' + LEAVE_STATUS[l.status][1]}>{LEAVE_STATUS[l.status][0]}</span>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {rejecting && (
        <Modal title={`Reject leave: ${rejecting.profiles?.name || ''}`} onClose={() => !busy && setRejecting(null)}>
          <form onSubmit={(e) => {
            e.preventDefault()
            const reason = rejectReason.trim()
            if (!reason) { setMsg('Enter a reason for rejecting this request'); return }
            decide(rejecting, 'rejected', reason)
          }}>
            <p className="muted" style={{ marginTop: 0 }}>
              {rejecting.type} leave · {fmtDate(rejecting.from_date)}
              {rejecting.to_date !== rejecting.from_date && <> – {fmtDate(rejecting.to_date)}</>}
            </p>
            <label htmlFor="rejection-reason">Reason for rejection</label>
            <textarea id="rejection-reason" rows="3" autoFocus value={rejectReason}
              placeholder="The employee will see this note" onChange={(e) => setRejectReason(e.target.value)} required />
            {msg && <p className="err">{msg}</p>}
            <div className="modal-actions">
              <button type="button" className="grey" disabled={busy} onClick={() => setRejecting(null)}>Cancel</button>
              <button className="red" disabled={busy}>{busy ? 'Saving...' : 'Reject request'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}

function Calendar() {
  const [m, setM] = useState(today().slice(0, 7))
  const [cal, setCal] = useState({})
  const [sel, setSel] = useState(null)
  const [f, setF] = useState({ type: 'holiday', title: '' })
  const days = daysOfMonth(m)

  const load = async () => {
    const { data } = await supabase.from('calendar_days').select('*').gte('date', days[0]).lte('date', days[days.length - 1])
    setCal(asMap(data))
  }
  useEffect(() => { load(); setSel(null) }, [m])

  function pick(d) {
    setSel(d)
    setF(cal[d] ? { type: cal[d].type, title: cal[d].title || '' } : { type: 'holiday', title: '' })
  }
  async function save() { await supabase.from('calendar_days').upsert({ date: sel, ...f }); load() }
  async function remove() { await supabase.from('calendar_days').delete().eq('date', sel); setSel(null); load() }

  return (
    <div className="card">
      <input type="month" value={m} onChange={(e) => setM(e.target.value)} />
      <p>Tap a date to mark a holiday, event, half day, or a working Sunday. Sundays are off by default.</p>
      <div className="grid7">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => <div key={w}>{w}</div>)}
        {Array.from({ length: new Date(days[0] + 'T00:00:00').getDay() }, (_, i) => <div key={'b' + i} />)}
        {days.map((d) => {
          const off = isOff(d, cal)
          const c = cal[d]
          const cls = 'day ' + (off ? 'off' : c ? 'ev' : '') + (sel === d ? ' sel' : '')
          return (
            <div key={d} className={cls} onClick={() => pick(d)}>
              <b>{+d.slice(8)}</b><br />{c ? (c.title || c.type) : ''}
            </div>
          )
        })}
      </div>
      {sel && (
        <div style={{ marginTop: 12 }}>
          <h3>{sel}</h3>
          <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            <option value="holiday">Holiday (day off)</option>
            <option value="working">Working day (overrides Sunday)</option>
            <option value="half-day">Half day</option>
            <option value="event">Event / note</option>
          </select>
          <input placeholder="Title (e.g. Onam)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <button onClick={save}>Save</button>{' '}
          {cal[sel] && <button className="red" onClick={remove}>Remove</button>}
        </div>
      )}
    </div>
  )
}
