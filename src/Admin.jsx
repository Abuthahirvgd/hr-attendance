import { useEffect, useState } from 'react'
import { supabase, today, fmtTime, daysOfMonth, statusOf, isOff, tagClass } from './supabase.js'
import { Tabs, Selfie, ChangePassword } from './Shared.jsx'

export default function Admin() {
  const [tab, setTab] = useState('dash')
  return (
    <>
      <Tabs
        tabs={[['dash', 'Dashboard'], ['att', 'Attendance'], ['emp', 'Employees'], ['leave', 'Leaves'], ['cal', 'Calendar'], ['me', 'Account']]}
        tab={tab} setTab={setTab}
      />
      {tab === 'dash' && <Dash />}
      {tab === 'att' && <Attendance />}
      {tab === 'emp' && <Employees />}
      {tab === 'leave' && <Leaves />}
      {tab === 'cal' && <Calendar />}
      {tab === 'me' && <ChangePassword />}
    </>
  )
}

const asMap = (rows) => Object.fromEntries((rows || []).map((x) => [x.date, x]))

function Dash() {
  const [s, setS] = useState(null)
  useEffect(() => {
    (async () => {
      const t = today()
      const [e, a, l, c] = await Promise.all([
        supabase.from('profiles').select('id').eq('role', 'employee').eq('active', true),
        supabase.from('attendance').select('user_id').eq('date', t),
        supabase.from('leave_requests').select('*').in('status', ['pending', 'approved']),
        supabase.from('calendar_days').select('*').eq('date', t),
      ])
      const total = (e.data || []).length
      const present = (a.data || []).length
      const onLeave = (l.data || []).filter((x) => x.status === 'approved' && x.from_date <= t && t <= x.to_date).length
      const off = isOff(t, asMap(c.data))
      setS({ total, present, onLeave, off, pending: (l.data || []).filter((x) => x.status === 'pending').length,
        absent: off ? 0 : Math.max(0, total - present - onLeave) })
    })()
  }, [])
  if (!s) return <p>Loading...</p>
  return (
    <>
      {s.off && <p className="card">Today is a day off: <b>{s.off}</b></p>}
      <div className="tiles">
        <div className="tile"><b>{s.total}</b>Employees</div>
        <div className="tile"><b>{s.present}</b>Present today</div>
        <div className="tile"><b>{s.onLeave}</b>On leave</div>
        <div className="tile"><b>{s.absent}</b>Not marked yet</div>
        <div className="tile"><b>{s.pending}</b>Leave requests waiting</div>
      </div>
    </>
  )
}

function Attendance() {
  const [d, setD] = useState(today())
  const [rows, setRows] = useState([])
  useEffect(() => {
    (async () => {
      const [e, a, l, c] = await Promise.all([
        supabase.from('profiles').select('*').eq('role', 'employee').eq('active', true).order('employee_id'),
        supabase.from('attendance').select('*').eq('date', d),
        supabase.from('leave_requests').select('*').eq('status', 'approved'),
        supabase.from('calendar_days').select('*').eq('date', d),
      ])
      const cal = asMap(c.data)
      setRows((e.data || []).map((p) => {
        const at = (a.data || []).find((x) => x.user_id === p.id)
        return { p, at, st: statusOf(d, at, (l.data || []).filter((x) => x.user_id === p.id), cal) }
      }))
    })()
  }, [d])
  return (
    <div className="card">
      <input type="date" value={d} onChange={(e) => setD(e.target.value)} />
      <div className="scroll">
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Status</th><th>In</th><th>Out</th><th>Selfie</th></tr></thead>
          <tbody>
            {rows.map(({ p, at, st }) => (
              <tr key={p.id}>
                <td>{p.employee_id}</td><td>{p.name}</td>
                <td><span className={tagClass(st)}>{st || '-'}</span></td>
                <td>{fmtTime(at?.check_in)}</td><td>{fmtTime(at?.check_out)}</td>
                <td><Selfie path={at?.selfie_path} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Employees() {
  const blank = { employee_id: '', name: '', designation: '', phone: '', password: '' }
  const [list, setList] = useState([])
  const [f, setF] = useState(blank)
  const [msg, setMsg] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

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
  async function add(e) {
    e.preventDefault()
    const r = await api({ action: 'create', ...f })
    setMsg(r.error || 'Employee created')
    if (!r.error) { setF(blank); load() }
  }
  async function toggle(p) {
    await supabase.from('profiles').update({ active: !p.active }).eq('id', p.id)
    load()
  }
  async function reset(p) {
    const pw = prompt(`New password for ${p.name} (min 6 characters)`)
    if (!pw) return
    const r = await api({ action: 'reset', id: p.id, password: pw })
    alert(r.error || 'Password updated')
  }

  return (
    <>
      <form className="card" onSubmit={add}>
        <h3>Add employee</h3>
        <input placeholder="Employee ID (e.g. EMP001)" value={f.employee_id} onChange={set('employee_id')} required />
        <input placeholder="Full name" value={f.name} onChange={set('name')} required />
        <input placeholder="Designation" value={f.designation} onChange={set('designation')} />
        <input placeholder="Phone" value={f.phone} onChange={set('phone')} />
        <input placeholder="Password (min 6 characters)" value={f.password} onChange={set('password')} required />
        <button>Create employee</button>
        <p>{msg}</p>
      </form>
      <div className="card scroll">
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Designation</th><th>Phone</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td>{p.employee_id}</td><td>{p.name}</td><td>{p.designation}</td><td>{p.phone}</td>
                <td><span className={'tag ' + (p.active ? 'ok' : 'bad')}>{p.active ? 'Active' : 'Disabled'}</span></td>
                <td>
                  <button className="sm grey" onClick={() => reset(p)}>Reset password</button>{' '}
                  <button className={'sm ' + (p.active ? 'red' : 'green')} onClick={() => toggle(p)}>{p.active ? 'Disable' : 'Enable'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Leaves() {
  const [list, setList] = useState([])
  const [flt, setFlt] = useState('pending')
  const [rejecting, setRejecting] = useState(null)
  const [rejectReason, setRejectReason] = useState('')
  const [msg, setMsg] = useState('')
  const load = async () => {
    let q = supabase.from('leave_requests').select('*, profiles(employee_id,name)').order('created_at', { ascending: false })
    if (flt !== 'all') q = q.eq('status', flt)
    const { data } = await q
    setList(data || [])
  }
  useEffect(() => { load() }, [flt])
  async function decide(id, status, reason = null) {
    const { error } = await supabase.from('leave_requests').update({
      status,
      reviewed_at: new Date().toISOString(),
      rejection_reason: status === 'rejected' ? reason : null,
    }).eq('id', id)
    if (error) { setMsg(error.message); return }
    setMsg('')
    setRejecting(null)
    setRejectReason('')
    load()
  }
  return (
    <div className="card">
      <select value={flt} onChange={(e) => setFlt(e.target.value)}>
        <option value="pending">Waiting for decision</option>
        <option value="approved">Approved</option>
        <option value="rejected">Rejected</option>
        <option value="all">All</option>
      </select>
      {msg && <p className="err">{msg}</p>}
      {list.length === 0 && <p>No leave requests here.</p>}
      <div className="scroll">
        <table>
          <tbody>
            {list.map((l) => (
              <tr key={l.id}>
                <td>{l.profiles?.employee_id} {l.profiles?.name}</td>
                <td>{l.from_date} to {l.to_date}</td>
                <td>{l.type}</td>
                <td style={{ whiteSpace: 'normal' }}>{l.reason}</td>
                <td>
                  {l.status === 'pending' ? (
                    rejecting === l.id ? (
                      <form onSubmit={(e) => {
                        e.preventDefault()
                        const reason = rejectReason.trim()
                        if (!reason) { setMsg('Enter a reason for rejecting this request'); return }
                        decide(l.id, 'rejected', reason)
                      }}>
                        <label htmlFor={`rejection-${l.id}`}>Reason for rejection</label>
                        <textarea
                          id={`rejection-${l.id}`}
                          rows="2"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          required
                        />
                        <button className="sm red">Confirm rejection</button>{' '}
                        <button className="sm grey" type="button" onClick={() => { setRejecting(null); setRejectReason(''); setMsg('') }}>Cancel</button>
                      </form>
                    ) : (
                      <>
                        <button className="sm green" onClick={() => decide(l.id, 'approved')}>Approve</button>{' '}
                        <button className="sm red" onClick={() => { setRejecting(l.id); setRejectReason(''); setMsg('') }}>Reject</button>
                      </>
                    )
                  ) : (
                    <>
                      <span className={'tag ' + (l.status === 'approved' ? 'ok' : 'bad')}>{l.status}</span>
                      {l.status === 'rejected' && l.rejection_reason && <p><b>Rejection note:</b> {l.rejection_reason}</p>}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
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
