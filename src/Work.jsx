// Work allocation: the admin assigns tasks (AdminWork); employees update their own (MyWork).
import { useEffect, useState } from 'react'
import { supabase, today } from './supabase.js'
import { Icon, Modal } from './Shared.jsx'

export const STATUS = {
  assigned: ['Assigned', 'warn'],
  in_progress: ['In progress', 'info'],
  completed: ['Completed', 'ok'],
}
const PRIORITY = { high: ['High', 'bad'], medium: ['Medium', 'warn'], low: ['Low', ''] }

const fmtDay = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '-')
const fmtStamp = (t) => (t ? new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-')
export const isOverdue = (t) => !!t.due_date && t.status !== 'completed' && t.due_date < today()
export const isDueToday = (t) => !!t.due_date && t.status !== 'completed' && t.due_date === today()

const StatusTag = ({ s }) => <span className={'tag ' + STATUS[s][1]}>{STATUS[s][0]}</span>
const PriorityTag = ({ p }) => <span className={'tag ' + PRIORITY[p][1]} title="Priority">{PRIORITY[p][0]}</span>
const Due = ({ t }) => (
  isOverdue(t) ? <span className="overdue">{fmtDay(t.due_date)} · Overdue</span>
    : isDueToday(t) ? <span className="overdue">{fmtDay(t.due_date)} · Due today</span>
    : <span>{fmtDay(t.due_date)}</span>
)

// Count tiles; clicking one sets the filter.
function Counts({ tasks, filter, setFilter }) {
  const n = (f) => tasks.filter(f).length
  const items = [
    ['assigned', 'Assigned', 'Not started yet', n((t) => t.status === 'assigned'), 'warn', 'listTodo'],
    ['in_progress', 'In progress', 'Being worked on', n((t) => t.status === 'in_progress'), 'info', 'play'],
    ['completed', 'Completed', 'Finished', n((t) => t.status === 'completed'), 'good', 'check'],
    ['overdue', 'Overdue', 'Past the due date', n(isOverdue), 'bad', 'alarm'],
  ]
  return (
    <div className="tiles">
      {items.map(([k, label, sub, value, tone, icon]) => (
        <button key={k} className={`tile ${tone}${filter === k ? ' picked' : ''}`} aria-pressed={filter === k}
          onClick={() => setFilter(filter === k ? 'all' : k)}>
          <div><b>{value}</b><div className="lbl">{label}</div><div className="sub">{sub}</div></div>
          <div className="ico"><Icon name={icon} size={22} /></div>
        </button>
      ))}
    </div>
  )
}

const matches = (t, filter) =>
  filter === 'all' ? true
    : filter === 'open' ? t.status !== 'completed'
      : filter === 'overdue' ? isOverdue(t)
        : t.status === filter

/* ---------------- Admin: assign and monitor ---------------- */

export function AdminWork() {
  const blank = { assigned_to: '', title: '', description: '', priority: 'medium', due_date: '', status: 'assigned' }
  const [tasks, setTasks] = useState(null)
  const [people, setPeople] = useState([])
  const [who, setWho] = useState('')
  const [filter, setFilter] = useState('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [f, setF] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [notice, setNotice] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function load() {
    const [t, p] = await Promise.all([
      supabase.from('tasks').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles').select('id,name,employee_id,active,department').eq('role', 'employee').order('name'),
    ])
    if (t.error) setMsg(t.error.message)
    setTasks(t.data || [])
    setPeople(p.data || [])
  }
  useEffect(() => { load() }, [])

  const byId = Object.fromEntries(people.map((p) => [p.id, p]))
  const term = q.trim().toLowerCase()
  const shown = (tasks || []).filter((t) =>
    (!who || t.assigned_to === who) && matches(t, filter) &&
    (!term || [t.title, t.description, byId[t.assigned_to]?.name].some((v) => (v || '').toLowerCase().includes(term))))

  function openAdd() { setEditing(null); setF({ ...blank, assigned_to: who }); setMsg(''); setNotice(''); setOpen(true) }
  function openEdit(t) {
    setEditing(t)
    setF({ assigned_to: t.assigned_to, title: t.title, description: t.description || '', priority: t.priority, due_date: t.due_date || '', status: t.status })
    setMsg(''); setNotice(''); setOpen(true)
  }
  function closeForm() { if (!busy) setOpen(false) }

  async function save(e) {
    e.preventDefault()
    setBusy(true); setMsg('')
    const row = {
      assigned_to: f.assigned_to, title: f.title.trim(), description: f.description.trim() || null,
      priority: f.priority, due_date: f.due_date || null,
    }
    const { error } = editing
      ? await supabase.from('tasks').update({ ...row, status: f.status }).eq('id', editing.id)
      : await supabase.from('tasks').insert(row)
    setBusy(false)
    if (error) { setMsg(error.message); return }
    setNotice(editing ? `"${row.title}" was updated` : `"${row.title}" was assigned to ${byId[row.assigned_to]?.name}`)
    setOpen(false)
    load()
  }
  async function remove(t) {
    if (!confirm(`Delete the task "${t.title}"? This cannot be undone.`)) return
    const { error } = await supabase.from('tasks').delete().eq('id', t.id)
    if (error) { alert(error.message); return }
    setNotice(`"${t.title}" was deleted`)
    load()
  }

  if (!tasks) return <div className="skeleton" style={{ height: 240 }} />
  const choosable = people.filter((p) => p.active || p.id === f.assigned_to)

  return (
    <>
      <Counts tasks={tasks.filter((t) => !who || t.assigned_to === who)} filter={filter} setFilter={setFilter} />

      <div className="toolbar">
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="Search tasks or employee" aria-label="Search tasks" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select aria-label="Employee" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">All employees</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.employee_id})</option>)}
        </select>
        <select aria-label="Status" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All tasks</option>
          <option value="open">Not completed</option>
          <option value="assigned">Assigned</option>
          <option value="in_progress">In progress</option>
          <option value="completed">Completed</option>
          <option value="overdue">Overdue</option>
        </select>
        <button className="with-icon" onClick={openAdd}><Icon name="plus" size={16} /> Assign work</button>
      </div>

      {notice && <div className="notice"><Icon name="check" size={16} /> {notice}</div>}

      {open && (
        <Modal title={editing ? 'Edit task' : 'Assign work'} onClose={closeForm}>
          <form onSubmit={save}>
            <label htmlFor="tk-who">Employee</label>
            <select id="tk-who" value={f.assigned_to} onChange={set('assigned_to')} required>
              <option value="" disabled>Choose an employee</option>
              {choosable.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.employee_id}){p.department ? ` · ${p.department}` : ''}</option>
              ))}
            </select>
            <label htmlFor="tk-title">Task</label>
            <input id="tk-title" placeholder="e.g. Prepare the monthly sales report" value={f.title} onChange={set('title')} required />
            <label htmlFor="tk-desc">Details</label>
            <textarea id="tk-desc" rows={3} placeholder="What needs to be done (optional)" value={f.description} onChange={set('description')} />
            <div className="form-grid">
              <div>
                <label htmlFor="tk-pri">Priority</label>
                <select id="tk-pri" value={f.priority} onChange={set('priority')}>
                  <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
                </select>
              </div>
              <div>
                <label htmlFor="tk-due">Due date</label>
                <input id="tk-due" type="date" value={f.due_date} onChange={set('due_date')} />
              </div>
              {editing && (
                <div className="full">
                  <label htmlFor="tk-st">Status</label>
                  <select id="tk-st" value={f.status} onChange={set('status')}>
                    {Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </div>
              )}
            </div>
            {editing?.note && <p className="muted">Employee's latest note: “{editing.note}”</p>}
            {msg && <p className="err">{msg}</p>}
            <div className="modal-actions">
              <button type="button" className="grey" onClick={closeForm} disabled={busy}>Cancel</button>
              <button disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Assign'}</button>
            </div>
          </form>
        </Modal>
      )}

      <div className="card">
        <div className="card-head">
          <h3>Tasks</h3>
          <span className="muted">{shown.length} of {tasks.length}</span>
        </div>
        {msg && !open && <p className="err">{msg}</p>}
        <div className="scroll">
          <table className="compact">
            <thead><tr><th>Task</th><th>Employee</th><th>Priority</th><th>Due</th><th>Status</th><th>Latest update</th><th></th></tr></thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={7} className="empty">{tasks.length ? 'No tasks match these filters.' : 'No work assigned yet. Use "Assign work" to add the first task.'}</td></tr>
              )}
              {shown.map((t) => {
                const p = byId[t.assigned_to]
                return (
                  <tr key={t.id}>
                    <td className="wrap"><b>{t.title}</b>{t.description && <small>{t.description}</small>}</td>
                    <td>{p ? <>{p.name}<div className="muted">{p.employee_id}</div></> : '-'}</td>
                    <td><PriorityTag p={t.priority} /></td>
                    <td>
                      {fmtDay(t.due_date)}
                      {isOverdue(t) && <div className="overdue small">Overdue</div>}
                      {isDueToday(t) && <div className="overdue small">Due today</div>}
                    </td>
                    <td><StatusTag s={t.status} /></td>
                    <td>
                      {new Date(t.updated_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })}
                      <div className="muted">{new Date(t.updated_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}</div>
                    </td>
                    <td className="row-actions">
                      <button className="icon-btn" title="Edit" aria-label={`Edit ${t.title}`} onClick={() => openEdit(t)}><Icon name="edit" size={16} /></button>
                      <button className="icon-btn danger" title="Delete" aria-label={`Delete ${t.title}`} onClick={() => remove(t)}><Icon name="trash" size={16} /></button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

/* ---------------- Employee: see and update own work ---------------- */

export function MyWork({ me }) {
  const [tasks, setTasks] = useState(null)
  const [filter, setFilter] = useState('open')

  async function load() {
    const { data } = await supabase.from('tasks').select('*').eq('assigned_to', me.id)
      .order('due_date', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false })
    setTasks(data || [])
  }
  useEffect(() => { load() }, [])

  if (!tasks) return <div className="skeleton" style={{ height: 240 }} />
  const shown = tasks.filter((t) => matches(t, filter))

  return (
    <>
      <Counts tasks={tasks} filter={filter} setFilter={setFilter} />
      <div className="seg" role="group" aria-label="Show">
        {[['open', 'To do'], ['completed', 'Completed'], ['all', 'All']].map(([k, l]) => (
          <button key={k} className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      {shown.length === 0 && (
        <div className="card empty">{tasks.length ? 'Nothing here.' : 'No work has been assigned to you yet.'}</div>
      )}
      <div className="task-list">
        {shown.map((t) => <TaskCard key={t.id} t={t} onSaved={load} />)}
      </div>
    </>
  )
}

function TaskCard({ t, onSaved }) {
  const [note, setNote] = useState(t.note || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { setNote(t.note || '') }, [t.note])

  async function update(status) {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('update_my_task', { p_id: t.id, p_status: status, p_note: note })
    setBusy(false)
    if (error) setErr(error.message)
    else onSaved()
  }

  return (
    <div className={'task' + (isOverdue(t) ? ' late' : '')}>
      <div className="task-head">
        <h3>{t.title}</h3>
        <div className="tags"><PriorityTag p={t.priority} /><StatusTag s={t.status} /></div>
      </div>
      {t.description && <p className="task-desc">{t.description}</p>}
      <div className="meta">
        <span>Due: <Due t={t} /></span>
        <span>Assigned: {new Date(t.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })}</span>
        {t.completed_at && <span>Completed: {fmtStamp(t.completed_at)}</span>}
      </div>
      <label htmlFor={`note-${t.id}`}>Progress note</label>
      <textarea id={`note-${t.id}`} rows={2} placeholder="What have you done so far? (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      {err && <p className="err">{err}</p>}
      <div className="task-actions">
        {t.status === 'assigned' && <button disabled={busy} onClick={() => update('in_progress')}>Start work</button>}
        {t.status === 'in_progress' && <button className="green" disabled={busy} onClick={() => update('completed')}>Mark completed</button>}
        {t.status === 'completed' && <button className="grey" disabled={busy} onClick={() => update('in_progress')}>Reopen</button>}
        <button className="grey" disabled={busy || note === (t.note || '')} onClick={() => update(t.status)}>Save note</button>
      </div>
    </div>
  )
}
