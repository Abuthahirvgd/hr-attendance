// HR Assistant: answers a parsed question with read-only queries.
// It uses the admin's own login, so the database rules (is_admin) decide what it can see.
// Nothing here inserts, updates or deletes.
import { supabase, today, fmtTime, statusOf, isOff, workedHours, fmtHours, calType, fmtClock, dayMap, isDayType, calOrder } from '../supabase.js'
import { parse, addDays, fmtD, daysBetween } from './parse.js'

// A reply: { text, items?: [{ title, sub, tag, tone }], more?, actions?: [{ label, tab }], chips?: [text], choices?: [{ label, value }] }
// text may use **bold** and new lines.

const istStart = (d) => new Date(d + 'T00:00:00+05:30').toISOString()
const istEnd = (d) => istStart(addDays(d, 1)) // exclusive
const plural = (n, word, many = word + 's') => `${n} ${n === 1 ? word : many}`
const istDay = (ts) => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const SHOW = 8 // list rows shown before "and N more"

const TASK_TAG = { assigned: ['Not started', 'warn'], in_progress: ['In progress', 'info'], completed: ['Completed', 'ok'] }
const LEAVE_TAG = { pending: ['Pending', 'warn'], approved: ['Approved', 'ok'], rejected: ['Rejected', 'bad'] }

export const SUGGESTIONS = [
  "Who is absent today?",
  'Pending leave requests',
  'Overdue tasks',
  'Who completed the most tasks this month?',
  "Who forgot to check out yesterday?",
  'Upcoming holidays',
  'Birthdays this month',
  'How many employees do we have?',
]

const HELP = {
  text: "Hi! I'm your HR Assistant. Ask me about **tasks**, **attendance**, **leave**, **holidays**, **birthdays** or **employee details**. For example:\n"
    + '• How many tasks did Ravi complete this month?\n'
    + "• Priya's attendance in November\n"
    + '• Who is on leave this week?\n'
    + '• Phone number of EMP004\n'
    + 'After an answer you can ask a follow-up like "and last month?" or "what about Priya?".',
  chips: SUGGESTIONS.slice(0, 6),
}

const FALLBACK = {
  text: "Sorry, I didn't understand that. I can answer questions about **tasks**, **attendance**, **leave**, **holidays**, **birthdays** and **employee details**. Try one of these:",
  chips: SUGGESTIONS.slice(0, 6),
}

// ---------- Employees (cached for a minute) ----------
let cache = { at: 0, list: null }
async function employees() {
  if (cache.list && Date.now() - cache.at < 60000) return cache.list
  const { data, error } = await supabase.from('profiles')
    .select('id,employee_id,name,designation,department,phone,email,dob,joined_on,active')
    .eq('role', 'employee').order('name')
  if (error) throw error
  cache = { at: Date.now(), list: data || [] }
  return cache.list
}

const who = (q) => (q.emp ? `**${q.emp.name}**` : q.dept ? `The **${q.dept}** team` : 'The team')
// Active employees in scope (one department, or everyone)
const scope = (q, emps) => emps.filter((e) => e.active && (!q.dept || e.department === q.dept))
const monthSoFar = (t) => ({ from: t.slice(0, 8) + '01', to: t, phrase: 'this month' })

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data || []
}

// ---------- Main entry ----------
// ctx: the previous question, for follow-ups. Returns { reply, ctx }.
export async function ask(text, ctx) {
  const emps = await employees()
  const q = parse(text, { today: today(), employees: emps, ctx })

  if (q.choices.length) {
    return {
      ctx,
      reply: {
        text: `I found ${q.choices.length} employees with that name. Which one did you mean?`,
        choices: q.choices.map((e) => ({ label: `${e.name} · ${e.employee_id}${e.department ? ` · ${e.department}` : ''}`, value: `${text} ${e.employee_id}` })),
      },
    }
  }
  if (q.unknownName && !q.emp && !q.dept && q.intent !== 'help' && q.intent !== 'holiday') {
    return {
      ctx,
      reply: {
        text: `I couldn't find an employee called "**${q.unknownName}**". Check the spelling, or use their full name or employee ID (like ${emps[0]?.employee_id || 'EMP001'}).`,
        actions: [{ label: 'Open Employees', tab: 'emp' }],
      },
    }
  }

  const handlers = { help: () => HELP, thanks: () => ({ text: "You're welcome! Ask me anything else whenever you need." }), tasks, attendance, leave, info, birthday, holiday, summary }
  const h = handlers[q.intent]
  if (!h) return { ctx, reply: FALLBACK }
  const reply = await h(q, emps)
  return { reply, ctx: ['help', 'thanks'].includes(q.intent) ? ctx : q }
}

// ---------- Tasks ----------
async function tasks(q, emps) {
  const t = today()
  const names = Object.fromEntries(emps.map((e) => [e.id, e.name]))
  const inScope = new Set(scope(q, emps).map((e) => e.id))
  let status = q.status
  let range = q.range
  if (q.rank) { status = 'completed'; range ||= monthSoFar(t) }

  let r = supabase.from('tasks').select('id,title,assigned_to,status,priority,due_date,created_at,completed_at')
  if (q.emp) r = r.eq('assigned_to', q.emp.id)
  const byCreated = (x) => (range ? x.gte('created_at', istStart(range.from)).lt('created_at', istEnd(range.to)) : x)
  if (status === 'completed') {
    r = r.eq('status', 'completed')
    if (range) r = r.gte('completed_at', istStart(range.from)).lt('completed_at', istEnd(range.to))
  } else if (status === 'open') r = byCreated(r.neq('status', 'completed'))
  else if (status === 'notstarted') r = byCreated(r.eq('status', 'assigned'))
  else if (status === 'ongoing') r = byCreated(r.eq('status', 'in_progress'))
  else if (status === 'overdue') r = byCreated(r.neq('status', 'completed').lt('due_date', t))
  else if (status === 'due') {
    range ||= { from: t, to: addDays(t, 6), phrase: 'in the next 7 days' }
    r = r.neq('status', 'completed').gte('due_date', range.from).lte('due_date', range.to)
  } else r = byCreated(r)

  let rows = await run(r.order('created_at', { ascending: false }))
  if (!q.emp && q.dept) rows = rows.filter((x) => inScope.has(x.assigned_to))
  const n = rows.length
  const when = range ? ` ${range.phrase}` : ''
  const assignedWhen = range && status !== 'completed' && status !== 'due' ? ` (assigned ${range.phrase})` : ''
  const actions = [{ label: 'Open Work page', tab: 'work' }]

  // Ranking: who completed the most
  if (q.rank) {
    const count = {}
    for (const x of rows) count[x.assigned_to] = (count[x.assigned_to] || 0) + 1
    const top = Object.entries(count).sort((a, b) => b[1] - a[1])
    if (!top.length) return { text: `No tasks were completed${when}${q.dept ? ` in ${q.dept}` : ''}.`, actions }
    const [first, c] = top[0]
    const tie = top.filter(([, v]) => v === c).length > 1
    return {
      text: tie
        ? `Several people share the top spot${when} with **${plural(c, 'completed task')}** each.`
        : `**${names[first] || 'Unknown'}** completed the most tasks${when}: **${c}**.`,
      items: top.slice(0, SHOW).map(([id, v], i) => ({ title: `${i + 1}. ${names[id] || 'Unknown'}`, tag: plural(v, 'task'), tone: i === 0 ? 'ok' : '' })),
      more: Math.max(0, top.length - SHOW),
      actions,
    }
  }

  // Sentence
  const s = {
    completed: q.emp
      ? (n ? `${who(q)} completed **${plural(n, 'task')}**${when || ' in total'}.` : `${who(q)} didn't complete any tasks${when}.`)
      : (n ? `**${plural(n, 'task')}** ${n === 1 ? 'was' : 'were'} completed${when}${q.dept ? ` by the ${q.dept} team` : ''}.` : `No tasks were completed${when}.`),
    open: `${q.emp ? `${who(q)} has` : n === 1 ? 'There is' : 'There are'} **${plural(n, 'open task')}**${assignedWhen}`,
    notstarted: `${q.emp ? `${who(q)} has` : n === 1 ? 'There is' : 'There are'} **${plural(n, 'task')}** not started yet${assignedWhen}`,
    ongoing: `${q.emp ? `${who(q)} has` : n === 1 ? 'There is' : 'There are'} **${plural(n, 'task')}** in progress${assignedWhen}`,
    overdue: n ? `${q.emp ? `${who(q)} has` : n === 1 ? 'There is' : 'There are'} **${plural(n, 'overdue task')}**${assignedWhen}` : `No overdue tasks${q.emp ? ` for ${who(q)}` : ''}. 🎉`,
    due: `**${plural(n, 'task')}** ${n === 1 ? 'is' : 'are'} due ${range?.phrase}${q.emp ? ` for ${who(q)}` : ''} and not completed yet`,
  }
  const breakdown = () => {
    const c = { completed: 0, in_progress: 0, assigned: 0 }
    for (const x of rows) c[x.status]++
    return `${c.completed} completed, ${c.in_progress} in progress, ${c.assigned} not started`
  }
  let text
  if (status === 'open') text = s.open + (n ? ` (${breakdown().split(', ').slice(1).join(', ')}).` : '.')
  else if (status in s) text = s[status] + (/[.!🎉]$/u.test(s[status]) ? '' : '.')
  else {
    text = q.emp
      ? `${who(q)} ${range ? `was assigned` : 'has'} **${plural(n, 'task')}**${when}${n ? `: ${breakdown()}.` : '.'}`
      : `**${plural(n, 'task')}** ${range ? `${n === 1 ? 'was' : 'were'} assigned${when}` : 'in total'}${q.dept ? ` in ${q.dept}` : ''}${n ? `: ${breakdown()}.` : '.'}`
  }
  if (status === 'overdue' || status === 'open' || status === 'due') {
    const late = rows.filter((x) => x.due_date && x.due_date < t).length
    if (status !== 'overdue' && late) text += ` ${late} of them ${late === 1 ? 'is' : 'are'} overdue.`
  }

  // Team questions about completed or all tasks: show who did them.
  if (!q.emp && (status === 'completed' || !status) && n) {
    const count = {}
    for (const x of rows) count[x.assigned_to] = (count[x.assigned_to] || 0) + 1
    const list = Object.entries(count).sort((a, b) => b[1] - a[1])
    return {
      text, actions,
      items: list.slice(0, SHOW).map(([id, v]) => ({ title: names[id] || 'Unknown', tag: plural(v, 'task') })),
      more: Math.max(0, list.length - SHOW),
    }
  }

  // Otherwise list the tasks themselves.
  // Open tasks first (soonest due date first), then completed ones (latest first).
  const sorted = [
    ...rows.filter((x) => x.status !== 'completed').sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999')),
    ...rows.filter((x) => x.status === 'completed').sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || '')),
  ]
  return {
    text, actions,
    items: sorted.slice(0, SHOW).map((x) => ({
      title: x.title,
      sub: [q.emp ? null : names[x.assigned_to] || 'Unknown',
        x.status === 'completed' && x.completed_at ? `Completed ${fmtD(istDay(x.completed_at))}` : dueText(x.due_date, t)].filter(Boolean).join(' · '),
      tag: TASK_TAG[x.status]?.[0],
      tone: x.status !== 'completed' && x.due_date && x.due_date < t ? 'bad' : TASK_TAG[x.status]?.[1],
    })),
    more: Math.max(0, n - SHOW),
  }
}

function dueText(d, t) {
  if (!d) return 'No due date'
  const n = daysBetween(t, d)
  if (n < 0) return `Overdue by ${plural(-n, 'day')}`
  if (n === 0) return 'Due today'
  if (n === 1) return 'Due tomorrow'
  return `Due ${fmtD(d)}`
}

// ---------- Attendance ----------
async function attendanceData(q, people, from, to) {
  const ids = people.map((p) => p.id)
  const narrow = q.emp || q.dept
  let a = supabase.from('attendance').select('user_id,date,check_in,check_out,check_in_by_admin,check_out_by_admin').gte('date', from).lte('date', to)
  let l = supabase.from('leave_requests').select('user_id,status,from_date,to_date,type').eq('status', 'approved').lte('from_date', to).gte('to_date', from)
  if (narrow) { a = a.in('user_id', ids); l = l.in('user_id', ids) }
  const [att, lv, cl] = await Promise.all([run(a), run(l), run(supabase.from('calendar_days').select('*').gte('date', from).lte('date', to))])
  const cal = dayMap(cl)
  const byUser = {}
  for (const r of att) (byUser[r.user_id] ||= {})[r.date] = r
  const leavesOf = (id) => lv.filter((x) => x.user_id === id)
  return { cal, byUser, leavesOf }
}

const minutesIST = (ts) => {
  const [h, m] = new Date(ts).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number)
  return h * 60 + m
}
const fmtMinutes = (m) => `${(Math.floor(m / 60) % 12) || 12}:${String(Math.round(m % 60)).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`
const toneOf = (st) => (st === 'Present' ? 'ok' : st === 'Absent' || st === 'No check-out' ? 'bad' : st === 'Working' ? 'info' : st ? 'warn' : '')

async function attendance(q, emps) {
  const t = today()
  const range = q.range || { from: t, to: t, phrase: 'today', single: true }
  if (range.from > t) return { text: `${range.phrase[0].toUpperCase() + range.phrase.slice(1)} hasn't happened yet, so there is no attendance to show.` }
  const to = range.to > t ? t : range.to
  const people = q.emp ? [q.emp] : scope(q, emps)
  if (!people.length) return { text: 'There are no active employees to check.' }
  const { cal, byUser, leavesOf } = await attendanceData(q, people, range.from, to)
  const actions = [{ label: 'Open Attendance', tab: 'att' }]
  const on = range.phrase
  const notJoined = (p, d) => !!p.joined_on && d < p.joined_on // days before someone joined don't count

  // One person, one day
  if (q.emp && range.single) {
    const d = range.from
    const at = byUser[q.emp.id]?.[d]
    const st = statusOf(d, at, leavesOf(q.emp.id), cal)
    const leaveRow = leavesOf(q.emp.id).find((x) => x.from_date <= d && d <= x.to_date)
    let text
    if (at) {
      text = `${who(q)} ${on}: **${st}**. Checked in at **${fmtTime(at.check_in)}**${at.check_in_by_admin ? ' (entered by admin)' : ''}`
        + (at.check_out ? `, checked out at **${fmtTime(at.check_out)}**${at.check_out_by_admin ? ' (entered by admin)' : ''}. Worked ${fmtHours(workedHours(at))}.` : d === t ? ', still working (not checked out yet).' : ', but did not check out.')
    } else if (st === 'Leave') text = `${who(q)} ${d < t ? 'was' : 'is'} on approved **${leaveRow?.type ? leaveRow.type + ' ' : ''}leave** ${on}.`
    else if (st === 'Not marked') text = `${who(q)} hasn't checked in yet today.`
    else if (st && st !== 'Absent') text = `${on[0].toUpperCase() + on.slice(1)} was a day off (**${st}**), and ${q.emp.name} did not check in.`
    else text = `${who(q)} was **absent** ${on} (no check-in).`
    return { text, actions }
  }

  // One person, a period
  if (q.emp) {
    const rec = byUser[q.emp.id] || {}
    const c = { Present: 0, 'Half day': 0, Leave: 0, Absent: 0 }
    const absentDays = []
    let hours = 0; let worked = 0; const ins = []
    for (let d = range.from; d <= to; d = addDays(d, 1)) {
      const at = rec[d]
      if (notJoined(q.emp, d)) continue
      if (at?.check_in) ins.push(minutesIST(at.check_in))
      if (d === t && !at?.check_out) continue // today counts once they check out
      const st = statusOf(d, at, leavesOf(q.emp.id), cal)
      const h = workedHours(at)
      if (h != null) { hours += h; worked++ }
      if (st === 'No check-out' || st === 'Absent') { c.Absent++; absentDays.push([d, st]) } else if (st in c) c[st]++
    }
    const total = c.Present + c['Half day'] + c.Leave + c.Absent
    const upTo = range.to >= t ? ' (up to today)' : ''
    let text = `${who(q)} ${on}${upTo}: **${c.Present} present**, ${c['Half day']} half ${c['Half day'] === 1 ? 'day' : 'days'}, ${c.Leave} on leave, **${c.Absent} absent**, out of ${plural(total, 'working day')}.`
    if (worked) text += `\nWorked **${fmtHours(hours)}** in total, about ${fmtHours(hours / worked)} a day.`
    if (ins.length) text += `\nAverage check-in time: **${fmtMinutes(ins.reduce((a, b) => a + b, 0) / ins.length)}**.`
    return {
      text, actions,
      items: absentDays.slice(0, SHOW).map(([d, st]) => ({ title: fmtD(d, true), sub: new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' }), tag: st === 'No check-out' ? 'No check-out' : 'Absent', tone: 'bad' })),
      more: Math.max(0, absentDays.length - SHOW),
    }
  }

  // Everyone, one day
  if (range.single) {
    const d = range.from
    const off = isOff(d, cal)
    const rows = people.filter((p) => !notJoined(p, d)).map((p) => {
      const at = byUser[p.id]?.[d]
      return { p, at, st: statusOf(d, at, leavesOf(p.id), cal) }
    })
    const inOffice = rows.filter((r) => r.at)
    const onLeave = rows.filter((r) => r.st === 'Leave')
    const missing = rows.filter((r) => !r.at && (r.st === 'Not marked' || r.st === 'Absent'))
    const dayOff = off ? ` ${on[0].toUpperCase() + on.slice(1)} is a day off (**${off}**).` : ''
    const person = (r, sub, tag, tone) => ({ title: r.p.name, sub: sub ?? [r.p.employee_id, r.p.department].filter(Boolean).join(' · '), tag: tag ?? (r.st === 'Not marked' ? 'Not checked in' : r.st), tone: tone ?? toneOf(r.st) })
    const inOut = (r) => `In ${fmtTime(r.at.check_in)} · Out ${r.at.check_out ? fmtTime(r.at.check_out) : '-'}`
    const list = (rs, map) => ({ items: rs.slice(0, SHOW).map(map), more: Math.max(0, rs.length - SHOW), actions })

    if (q.sub === 'absent') {
      const word = d === t ? 'not checked in yet' : 'absent'
      if (off && !missing.length) return { text: `Nobody is ${word} ${on}.${dayOff}`, actions }
      const text = missing.length
        ? `**${plural(missing.length, 'employee')}** ${missing.length === 1 ? 'is' : 'are'} ${word} ${on}${onLeave.length ? ` (plus ${onLeave.length} on approved leave)` : ''}.${dayOff}`
        : `Everyone has checked in ${on}${onLeave.length ? `, apart from ${onLeave.length} on approved leave` : ''}. 🎉`
      return { text, ...list(missing, (r) => person(r, null, d === t ? 'Not checked in' : 'Absent', 'bad')) }
    }
    if (q.sub === 'nocheckout') {
      const open = inOffice.filter((r) => !r.at.check_out)
      const text = open.length
        ? d === t ? `**${plural(open.length, 'employee')}** ${open.length === 1 ? 'has' : 'have'} not checked out yet today.` : `**${plural(open.length, 'employee')}** did not check out ${on}. You can add the time from the Attendance page.`
        : `Everyone who checked in ${on} has checked out.`
      return { text, ...list(open, (r) => person(r, `Checked in ${fmtTime(r.at.check_in)}`, d === t ? 'Working' : 'No check-out', d === t ? 'info' : 'bad')) }
    }
    if (q.sub === 'late' || q.sub === 'early') {
      const late = q.sub === 'late'
      const sorted = [...inOffice].sort((a, b) => (late ? b.at.check_in.localeCompare(a.at.check_in) : a.at.check_in.localeCompare(b.at.check_in)))
      if (!sorted.length) return { text: `Nobody has checked in ${on}.${dayOff}`, actions }
      return {
        text: `The app has no fixed office start time, so here are the check-ins ${on}, ${late ? 'latest' : 'earliest'} first. **${sorted[0].p.name}** checked in ${late ? 'last' : 'first'}, at ${fmtTime(sorted[0].at.check_in)}.`,
        ...list(sorted, (r) => person(r, inOut(r), fmtTime(r.at.check_in), '')),
      }
    }
    if (q.sub === 'present') {
      const text = `**${plural(inOffice.length, 'employee')}** checked in ${on}, out of ${rows.length}.${dayOff}`
      return { text, ...list(inOffice, (r) => person(r, inOut(r))) }
    }
    const text = `${on[0].toUpperCase() + on.slice(1)}${q.dept ? ` in ${q.dept}` : ''}: **${inOffice.length} checked in**, ${onLeave.length} on leave, **${missing.length} ${d === t ? 'not checked in yet' : 'absent'}**, out of ${plural(rows.length, 'employee')}.${dayOff}`
    const order = { 'Not marked': 0, Absent: 0, 'No check-out': 1, Leave: 2, 'Half day': 3, Working: 4, Present: 5 }
    return { text, ...list([...rows].sort((a, b) => (order[a.st] ?? 6) - (order[b.st] ?? 6)), (r) => person(r, r.at ? inOut(r) : null)) }
  }

  // Everyone, a period: one row per employee
  const rows = people.map((p) => {
    const c = { Present: 0, 'Half day': 0, Leave: 0, Absent: 0 }
    const rec = byUser[p.id] || {}
    for (let d = range.from; d <= to; d = addDays(d, 1)) {
      if (notJoined(p, d) || (d === t && !rec[d]?.check_out)) continue
      const st = statusOf(d, rec[d], leavesOf(p.id), cal)
      if (st === 'No check-out') c.Absent++
      else if (st in c) c[st]++
    }
    return { p, c }
  })
  const sum = (k) => rows.reduce((a, r) => a + r.c[k], 0)
  const byAbsent = q.sub === 'absent' || q.sub === 'late' || q.rank
  const sorted = [...rows].sort((a, b) => (byAbsent ? b.c.Absent - a.c.Absent : b.c.Present - a.c.Present) || a.p.name.localeCompare(b.p.name))
  return {
    text: `Attendance ${on}${range.to >= t ? ' (up to today)' : ''}${q.dept ? ` for ${q.dept}` : ''}: **${plural(sum('Present'), 'present day')}**, ${plural(sum('Half day'), 'half day')}, ${plural(sum('Leave'), 'leave day')} and **${plural(sum('Absent'), 'absent day')}** across ${plural(people.length, 'employee')}.`
      + (byAbsent ? '\nMost absences first:' : ''),
    items: sorted.slice(0, SHOW).map(({ p, c }) => ({
      title: p.name,
      sub: `${c.Present} present · ${c['Half day']} half · ${c.Leave} leave · ${c.Absent} absent`,
      tag: c.Absent ? `${c.Absent} absent` : 'No absences',
      tone: c.Absent ? 'bad' : 'ok',
    })),
    more: Math.max(0, sorted.length - SHOW),
    actions,
  }
}

// ---------- Leave ----------
const leaveDays = (a, b) => daysBetween(a, b) + 1

async function leave(q, emps) {
  const t = today()
  const names = Object.fromEntries(emps.map((e) => [e.id, e]))
  const inScope = new Set(scope(q, emps).map((e) => e.id))
  const actions = [{ label: 'Open Leaves', tab: 'leave' }]
  const row = (x, showName = !q.emp) => ({
    title: showName ? names[x.user_id]?.name || 'Unknown' : `${x.type} leave`,
    sub: [showName ? `${x.type} leave` : null, x.from_date === x.to_date ? fmtD(x.from_date, true) : `${fmtD(x.from_date)} – ${fmtD(x.to_date, true)}`, plural(leaveDays(x.from_date, x.to_date), 'day')].filter(Boolean).join(' · '),
    tag: LEAVE_TAG[x.status][0],
    tone: LEAVE_TAG[x.status][1],
  })
  const filterScope = (rows) => (q.emp ? rows : q.dept ? rows.filter((x) => inScope.has(x.user_id)) : rows)
  const base = () => {
    let r = supabase.from('leave_requests').select('id,user_id,from_date,to_date,type,reason,status,created_at')
    if (q.emp) r = r.eq('user_id', q.emp.id)
    return r
  }

  if (q.sub === 'pending') {
    const rows = filterScope(await run(base().eq('status', 'pending').order('created_at')))
    return {
      text: rows.length ? `**${plural(rows.length, 'leave request')}** ${rows.length === 1 ? 'is' : 'are'} waiting for your decision${q.emp ? ` from ${who(q)}` : ''}.` : `No leave requests are waiting${q.emp ? ` from ${who(q)}` : ''}. All caught up!`,
      items: rows.slice(0, SHOW).map((x) => row(x)), more: Math.max(0, rows.length - SHOW), actions,
    }
  }

  // One person's leave over a period (default: this year)
  if (q.emp) {
    const range = q.range || { from: t.slice(0, 4) + '-01-01', to: t.slice(0, 4) + '-12-31', phrase: 'this year' }
    let rows = await run(base().lte('from_date', range.to).gte('to_date', range.from).order('from_date', { ascending: false }))
    if (q.sub === 'rejected') rows = rows.filter((x) => x.status === 'rejected')
    const clip = (x) => leaveDays(x.from_date < range.from ? range.from : x.from_date, x.to_date > range.to ? range.to : x.to_date)
    const days = rows.filter((x) => x.status === 'approved').reduce((a, x) => a + clip(x), 0)
    const c = (s) => rows.filter((x) => x.status === s).length
    const text = rows.length
      ? `${who(q)} ${range.phrase}: **${plural(days, 'day')}** of approved leave (${plural(c('approved'), 'request')}), ${c('pending')} pending, ${c('rejected')} rejected.`
      : `${who(q)} has no leave requests ${range.phrase}.`
    return { text, items: rows.slice(0, SHOW).map((x) => row(x, false)), more: Math.max(0, rows.length - SHOW), actions }
  }

  if (q.sub === 'rejected') {
    const range = q.range || { from: t.slice(0, 7) + '-01', to: t, phrase: 'this month' }
    const rows = filterScope(await run(base().eq('status', 'rejected').lte('from_date', range.to).gte('to_date', range.from).order('from_date', { ascending: false })))
    return { text: rows.length ? `**${plural(rows.length, 'leave request')}** ${rows.length === 1 ? 'was' : 'were'} rejected ${range.phrase}.` : `No leave requests were rejected ${range.phrase}.`, items: rows.slice(0, SHOW).map((x) => row(x)), more: Math.max(0, rows.length - SHOW), actions }
  }

  // Who is on leave (default: today), plus a note about pending requests
  const range = q.range || { from: t, to: t, phrase: 'today', single: true }
  const [rows, pending] = await Promise.all([
    run(base().eq('status', 'approved').lte('from_date', range.to).gte('to_date', range.from).order('from_date')).then(filterScope),
    q.sub === 'on' ? Promise.resolve(null) : run(base().eq('status', 'pending')).then(filterScope),
  ])
  const ppl = new Set(rows.map((x) => x.user_id)).size
  const past = range.to < t
  const verb = past ? (ppl === 1 ? 'was' : 'were') : (ppl === 1 ? 'is' : 'are')
  let text = ppl
    ? `**${plural(ppl, 'employee')}** ${verb} on approved leave ${range.phrase}${q.dept ? ` in ${q.dept}` : ''}.`
    : `Nobody ${past ? 'was' : 'is'} on approved leave ${range.phrase}${q.dept ? ` in ${q.dept}` : ''}.`
  if (pending?.length) text += `\n${plural(pending.length, 'request')} ${pending.length === 1 ? 'is' : 'are'} waiting for your decision.`
  return {
    text, items: rows.slice(0, SHOW).map((x) => row(x)), more: Math.max(0, rows.length - SHOW),
    actions, chips: pending?.length ? ['Pending leave requests'] : undefined,
  }
}

// ---------- Employee info ----------
function since(d, t) {
  if (!d) return ''
  let months = (+t.slice(0, 4) - +d.slice(0, 4)) * 12 + (+t.slice(5, 7) - +d.slice(5, 7)) - (+t.slice(8) < +d.slice(8) ? 1 : 0)
  if (months < 0) return 'starts soon'
  const y = Math.floor(months / 12); months %= 12
  if (!y && !months) return 'less than a month ago'
  return [y && plural(y, 'year'), months && plural(months, 'month')].filter(Boolean).join(' ') + ' ago'
}

// Next birthday on or after t: { date, age }
function nextBirthday(dob, t) {
  const [by, bm, bd] = dob.split('-').map(Number)
  for (let y = +t.slice(0, 4); y <= +t.slice(0, 4) + 1; y++) {
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
    const d = bm === 2 && bd === 29 && !leap ? `${y}-02-28` : `${y}-${String(bm).padStart(2, '0')}-${String(bd).padStart(2, '0')}`
    if (d >= t) return { date: d, age: y - by }
  }
  return null
}

async function info(q, emps) {
  const t = today()
  const actions = [{ label: 'Open Employees', tab: 'emp' }]
  if (q.emp) {
    const e = q.emp
    const val = {
      phone: ['Phone', e.phone],
      email: ['Email', e.email],
      dept: ['Department', e.department],
      designation: ['Designation', e.designation],
      joined: ['Joined', e.joined_on && `${fmtD(e.joined_on, true)} (${since(e.joined_on, t)})`],
      dob: ['Date of birth', e.dob && (() => { const nb = nextBirthday(e.dob, t); return `${fmtD(e.dob, true)}${nb ? ` · ${nb.date === t ? 'birthday is today! 🎂' : `next birthday ${fmtD(nb.date)} (turns ${nb.age})`}` : ''}` })()],
      id: ['Employee ID', e.employee_id],
    }
    const fields = q.fields.length ? q.fields : ['id', 'designation', 'dept', 'phone', 'email', 'joined', 'dob']
    const lines = fields.map((k) => `${val[k][0]}: ${val[k][1] ? `**${val[k][1]}**` : 'not added yet'}`)
    return {
      text: `**${e.name}** (${e.employee_id})${e.active ? '' : ' · account disabled'}\n${lines.join('\n')}`,
      actions,
      chips: [`${e.name}'s tasks this month`, `${e.name}'s attendance this month`],
    }
  }

  const active = emps.filter((e) => e.active)
  if (q.sub === 'joiners') {
    const range = q.range || { from: t.slice(0, 4) + '-01-01', to: t, phrase: 'this year' }
    const rows = active.filter((e) => e.joined_on && e.joined_on >= range.from && e.joined_on <= range.to).sort((a, b) => b.joined_on.localeCompare(a.joined_on))
    return {
      text: rows.length ? `**${plural(rows.length, 'employee')}** joined ${range.phrase}.` : `Nobody joined ${range.phrase}.`,
      items: rows.slice(0, SHOW).map((e) => ({ title: e.name, sub: [e.designation, e.department].filter(Boolean).join(' · ') || e.employee_id, tag: fmtD(e.joined_on, true) })),
      more: Math.max(0, rows.length - SHOW), actions,
    }
  }
  if (q.dept) {
    const rows = active.filter((e) => e.department === q.dept)
    return {
      text: `The **${q.dept}** team has **${plural(rows.length, 'active employee')}**.`,
      items: rows.slice(0, SHOW).map((e) => ({ title: e.name, sub: [e.employee_id, e.designation].filter(Boolean).join(' · '), tag: e.phone || '' })),
      more: Math.max(0, rows.length - SHOW), actions,
    }
  }
  // Head count by department
  const byDept = {}
  for (const e of active) byDept[e.department || 'No department'] = (byDept[e.department || 'No department'] || 0) + 1
  const disabled = emps.length - active.length
  return {
    text: `You have **${plural(active.length, 'active employee')}**${disabled ? ` (and ${disabled} disabled)` : ''}.${Object.keys(byDept).length > 1 ? ' By department:' : ''}`,
    items: Object.keys(byDept).length > 1 ? Object.entries(byDept).sort((a, b) => b[1] - a[1]).map(([d, n]) => ({ title: d, tag: plural(n, 'person', 'people') })) : undefined,
    actions,
  }
}

// ---------- Birthdays ----------
async function birthday(q, emps) {
  const t = today()
  const range = q.range || { from: t, to: addDays(t, 30), phrase: 'in the next 30 days' }
  const rows = []
  for (const e of scope(q, emps)) {
    if (!e.dob) continue
    const [, m, d] = e.dob.split('-')
    for (let y = +range.from.slice(0, 4); y <= +range.to.slice(0, 4); y++) {
      const date = m === '02' && d === '29' && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1 ? `${y}-02-28` : `${y}-${m}-${d}`
      if (date >= range.from && date <= range.to) rows.push({ e, date, age: y - +e.dob.slice(0, 4) })
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date))
  const missing = scope(q, emps).filter((e) => !e.dob).length
  return {
    text: (rows.length ? `**${plural(rows.length, 'birthday')}** ${range.phrase}. 🎂` : `No birthdays ${range.phrase}.`)
      + (missing ? `\n(${plural(missing, 'employee has', 'employees have')} no date of birth saved.)` : ''),
    items: rows.slice(0, SHOW).map(({ e, date, age }) => {
      const n = daysBetween(t, date)
      return { title: e.name, sub: `${fmtD(date)} · turns ${age}`, tag: n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 0 ? `In ${n} days` : 'Done', tone: n === 0 ? 'ok' : n > 0 ? 'info' : '' }
    }),
    more: Math.max(0, rows.length - SHOW),
  }
}

// ---------- Holidays ----------
async function holiday(q) {
  const t = today()
  const actions = [{ label: 'Open Calendar', tab: 'cal' }]
  if (q.sub === 'check' && q.range) {
    const d = q.range.from
    const rows = await run(supabase.from('calendar_days').select('*').eq('date', d))
    const cal = dayMap(rows)
    const off = isOff(d, cal)
    const c = cal[d]
    const label = q.range.phrase.startsWith('on ') ? fmtD(d, true) : q.range.phrase
    const Label = label[0].toUpperCase() + label.slice(1)
    const others = rows.filter((x) => !isDayType(x.type)).sort(calOrder)
    const text = off
      ? `Yes, ${label} is a day off: **${off}**.`
      : c?.type === 'half-day' ? `${Label} is a **half day**${c.title ? ` (${c.title})` : ''}.`
        : `No, ${label} is a **working day**${c?.type === 'working' ? ' (a working Sunday)' : ''}.`
    const items = others.map((x) => ({ title: x.title || calType(x.type).label, sub: x.time ? fmtClock(x.time) : 'No time set', tag: calType(x.type).label, tone: calType(x.type).tone }))
    return { text: text + (others.length ? ` It has ${plural(others.length, 'calendar entry', 'calendar entries')}:` : ''), items, actions }
  }
  const range = q.range || { from: t, to: addDays(t, 60), phrase: 'in the next 60 days' }
  const rows = (await run(supabase.from('calendar_days').select('*').gte('date', range.from).lte('date', range.to).neq('type', 'working'))).sort(calOrder)
  const hol = rows.filter((x) => x.type === 'holiday').length
  return {
    text: rows.length
      ? `**${plural(hol, 'holiday')}**${rows.length > hol ? ` and ${plural(rows.length - hol, 'other calendar entry', 'other calendar entries')}` : ''} ${range.phrase}. Sundays are off unless marked as working days.`
      : `No holidays or events are marked ${range.phrase}. Sundays are off as usual.`,
    items: rows.slice(0, SHOW).map((x) => ({
      title: x.title || calType(x.type).label,
      sub: new Date(x.date + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) + (x.time ? ` · ${fmtClock(x.time)}` : ''),
      tag: calType(x.type).label, tone: calType(x.type).tone,
    })),
    more: Math.max(0, rows.length - SHOW),
    actions,
  }
}

// ---------- One employee at a glance ----------
async function summary(q) {
  const t = today()
  const e = q.emp
  const range = q.range || monthSoFar(t)
  const [tk, att, lv] = await Promise.all([
    run(supabase.from('tasks').select('status,due_date,completed_at').eq('assigned_to', e.id)),
    attendance({ ...q, intent: 'attendance', range: { ...range, single: range.from === range.to } }, [e]),
    run(supabase.from('leave_requests').select('status').eq('user_id', e.id).eq('status', 'pending')),
  ])
  const done = tk.filter((x) => x.status === 'completed' && x.completed_at && istDay(x.completed_at) >= range.from && istDay(x.completed_at) <= range.to).length
  const open = tk.filter((x) => x.status !== 'completed')
  const overdue = open.filter((x) => x.due_date && x.due_date < t).length
  const head = [e.designation, e.department].filter(Boolean).join(' · ')
  // The attendance answer starts with "**Name** this month (up to today): ..."; keep only the numbers.
  let attLine = att.text.split('\n')[0]
  const lead = `**${e.name}** ${range.phrase}`
  if (attLine.startsWith(lead) && attLine.includes(': ')) attLine = attLine.slice(attLine.indexOf(': ') + 2)
  return {
    text: `**${e.name}** (${e.employee_id})${head ? ` · ${head}` : ''}${e.active ? '' : ' · account disabled'}\n`
      + `Tasks: **${done} completed** ${range.phrase}; ${plural(open.length, 'open task')} now${overdue ? `, **${overdue} overdue**` : ''}.\n`
      + `Attendance ${range.phrase}: ${attLine}`
      + (lv.length ? `\nLeave: ${plural(lv.length, 'request')} waiting for your decision.` : ''),
    chips: [`${e.name}'s tasks ${range.phrase}`, `${e.name}'s attendance ${range.phrase}`, `${e.name}'s details`],
  }
}
