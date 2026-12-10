// HR Assistant: turns an admin's question into a structured query.
// Pure functions only (no database, no React), so the rules are easy to test and extend.
//
// parse(text, { today, employees, ctx }) returns:
//   { intent, emp, choices, unknownName, range, status, sub, field, dept, rank, all }
//   intent: 'help' | 'thanks' | 'tasks' | 'attendance' | 'leave' | 'info' | 'birthday' | 'holiday' | 'summary' | null

// ---------- Dates ('YYYY-MM-DD' strings, India dates) ----------
const D = (s) => new Date(s + 'T00:00:00Z')
const iso = (d) => d.toISOString().slice(0, 10)
export const addDays = (s, n) => iso(new Date(D(s).getTime() + n * 864e5))
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate() // m is 1-12
const validDate = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m)
export const fmtD = (s, year = false) =>
  D(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' })
const monthLabel = (y, m) => new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const daysBetween = (a, b) => Math.round((D(b) - D(a)) / 864e5)

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const MON = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const monthNo = (s) => MONTHS.findIndex((m) => m.startsWith(s.slice(0, 3))) + 1
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

// range: { from, to, phrase, single }  phrase reads after a verb: "today", "this month", "in November 2026", "on 5 Dec 2026"
const day = (d, phrase) => ({ from: d, to: d, phrase: phrase || `on ${fmtD(d, true)}`, single: true })
const span = (from, to, phrase) => ({ from, to, phrase, single: from === to })
const month = (y, m, phrase) => span(ymd(y, m, 1), ymd(y, m, lastDay(y, m)), phrase || `in ${monthLabel(y, m)}`)

// Finds a date or period in the (lower-case) question. t = today.
export function parseRange(s, t) {
  const [ty, tm] = t.split('-').map(Number)
  let m

  if ((m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/)) && validDate(+m[1], +m[2], +m[3])) return day(ymd(+m[1], +m[2], +m[3]))
  // Indian order: 05/12/2026 or 5-12-2026 is 5 December
  if ((m = s.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/))) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]
    if (validDate(y, +m[2], +m[1])) return day(ymd(y, +m[2], +m[1]))
  }
  const pickYear = (mo, d, y) => (y ? +y : ymd(ty, mo, d || 1) > t && !d ? ty - 1 : ty)
  if ((m = s.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MON})\\b(?:,? (\\d{4}))?`)))) {
    const mo = monthNo(m[2]); const y = m[3] ? +m[3] : ty
    if (validDate(y, mo, +m[1])) return day(ymd(y, mo, +m[1]))
  }
  if ((m = s.match(new RegExp(`\\b(${MON}) (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (\\d{4}))?`))) && !/^\d{4}$/.test(m[2])) {
    const mo = monthNo(m[1]); const y = m[3] ? +m[3] : ty
    if (+m[2] <= 31 && validDate(y, mo, +m[2])) return day(ymd(y, mo, +m[2]))
  }

  if (/\bday before yesterday\b/.test(s)) return day(addDays(t, -2))
  if (/\byesterday\b/.test(s)) return day(addDays(t, -1), 'yesterday')
  if (/\b(today|tonight|now|right now|currently|so far today)\b/.test(s)) return day(t, 'today')
  if (/\btomorrow\b/.test(s)) return day(addDays(t, 1), 'tomorrow')

  if ((m = s.match(/\b(?:last|past|previous) (\d{1,3}) (day|week|month)s?\b/))) {
    const n = +m[1]
    const from = m[2] === 'day' ? addDays(t, -(n - 1)) : m[2] === 'week' ? addDays(t, -(7 * n - 1)) : addDays(t, -(30 * n - 1))
    return span(from, t, `in the last ${n} ${m[2]}${n === 1 ? '' : 's'}`)
  }
  if ((m = s.match(/\b(?:next|coming) (\d{1,3}) (day|week|month)s?\b/))) {
    const n = +m[1]
    const days = m[2] === 'day' ? n : m[2] === 'week' ? 7 * n : 30 * n
    return span(t, addDays(t, days), `in the next ${n} ${m[2]}${n === 1 ? '' : 's'}`)
  }

  const dow = D(t).getUTCDay() // 0 = Sunday
  const monday = addDays(t, -((dow + 6) % 7))
  if (/\b(this|current) week\b|\bweek so far\b/.test(s)) return span(monday, addDays(monday, 6), 'this week')
  if (/\b(last|previous|past) week\b/.test(s)) return span(addDays(monday, -7), addDays(monday, -1), 'last week')
  if (/\bnext week\b/.test(s)) return span(addDays(monday, 7), addDays(monday, 13), 'next week')

  if (/\b(this|current) month\b|\bmonth so far\b/.test(s)) return month(ty, tm, 'this month')
  if (/\b(last|previous|past) month\b/.test(s)) return tm === 1 ? month(ty - 1, 12, 'last month') : month(ty, tm - 1, 'last month')
  if (/\bnext month\b/.test(s)) return tm === 12 ? month(ty + 1, 1, 'next month') : month(ty, tm + 1, 'next month')

  if (/\b(this|current) year\b/.test(s)) return span(`${ty}-01-01`, `${ty}-12-31`, 'this year')
  if (/\b(last|previous) year\b/.test(s)) return span(`${ty - 1}-01-01`, `${ty - 1}-12-31`, 'last year')
  if ((m = s.match(/\b(?:in|for|during|of) (20\d\d)\b/))) return span(`${m[1]}-01-01`, `${m[1]}-12-31`, `in ${m[1]}`)

  // A month name on its own. "may" is a common word, so it needs a year or "in/for/of/during" before it.
  if ((m = s.match(new RegExp(`\\b(?:(in|for|of|during|since) )?(${MON})\\b(?: (20\\d\\d))?`)))) {
    if (m[2] !== 'may' || m[1] || m[3]) {
      const mo = monthNo(m[2])
      return month(pickYear(mo, 0, m[3]), mo)
    }
  }

  // A weekday: the latest one up to today ("on monday" = this Monday, or last Monday if it is still coming).
  if ((m = s.match(/\b(?:on |last )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/))) {
    const want = WEEKDAYS.indexOf(m[1])
    let back = (dow - want + 7) % 7
    if (back === 0 && /\blast\b/.test(m[0])) back = 7
    return day(addDays(t, -back), back === 0 ? 'today' : `on ${m[1][0].toUpperCase() + m[1].slice(1)} (${fmtD(addDays(t, -back))})`)
  }
  return null
}

// ---------- Text helpers ----------
export const norm = (s) => s.toLowerCase()
  .replace(/[’`]/g, "'")
  .replace(/'s\b/g, '')
  .replace(/'/g, '')
  .replace(/[^a-z0-9/.\-\s]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

// Hyphens and dots are kept for dates; elsewhere they are spaces ("check-in" -> "check in").
const words = (s) => s.replace(/(?<!\d)[-.]|[-.](?!\d)/g, ' ').replace(/\s+/g, ' ').trim()

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return row[b.length]
}

// Words the assistant understands; they are never taken as part of a person's name.
const VOCAB = `a an the and or but of to in on at by for from with about as is are was were be been am do does did done
  has have had will would can could should shall may might must not no yes any all every each some much many more most
  how what who whom whose which when where why there here this that these those it its me my mine i you your we our us
  he she him her his they them their please show tell give list find get see check know want need let lets
  number count total much many times time day days week weeks month months year years date dates
  today tonight now yesterday tomorrow current currently last past previous next coming upcoming so far since till until between
  january february march april may june july august september october november december
  jan feb mar apr jun jul aug sep sept oct nov dec monday tuesday wednesday thursday friday saturday sunday
  task tasks work works working worked assignment assignments assigned job jobs overdue due deadline deadlines pending open
  completed complete completion finished finish done closed ongoing progress started start new remaining incomplete unfinished left late delayed missed
  attendance present absent came come comes arrived arrive check checked checkin checkout in out punch punched marked mark hours hour
  worked late early earliest latest first office show half full leave leaves vacation off holiday holidays festival festivals calendar
  request requests waiting approve approved approval rejected reject review
  birthday birthdays bday born dob birth phone mobile contact email mail department dept designation position role title team
  joined joining join details detail info information profile about employee employees staff people person member members everyone everybody
  anyone someone somebody top best highest rank ranking leaderboard performance performer performers summary report status
  hi hello hey hai help thanks thank ok okay good morning afternoon evening also too again same then only just than
  did didnt not dont doesnt isnt havent hasnt yet still forgot forget missing without within during whole entire`.split(/\s+/)
const STOP = new Set(VOCAB)

// ---------- Employee matching ----------
// Scores every employee against the question; returns the best ones.
function matchEmployees(tokens, employees) {
  const scored = []
  const text = ' ' + tokens.join(' ') + ' '
  for (const e of employees) {
    let score = 0
    const id = (e.employee_id || '').toLowerCase()
    const full = norm(e.name || '')
    const parts = full.split(' ').filter((p) => p.length >= 2)
    if (id && tokens.includes(id)) score = 100
    else if (full && text.includes(' ' + full + ' ')) score = 90
    else {
      for (const p of parts) {
        if (tokens.includes(p)) score += p === parts[0] ? 45 : 40
        else if (p.length >= 4) {
          const near = tokens.some((tk) => tk.length >= 3 && !STOP.has(tk) && lev(tk, p) <= (p.length >= 7 ? 2 : 1))
          if (near) score += 25
        }
      }
    }
    if (score > 0) scored.push({ e, score })
  }
  if (!scored.length) return []
  const top = Math.max(...scored.map((x) => x.score))
  return scored.filter((x) => x.score === top).map((x) => x.e)
}

// A word after "by/of/for/..." that is not a known word: probably a name we could not find.
function unknownNameIn(tokens, known) {
  for (let i = 0; i < tokens.length - 1; i++) {
    if (!/^(by|of|for|from|about|did|does|is|was|has|have|to|with)$/.test(tokens[i])) continue
    const w = tokens[i + 1]
    if (w.length >= 3 && !STOP.has(w) && !known.has(w) && !/\d/.test(w)) return w
  }
  return null
}

// ---------- Question patterns ----------
const RX = {
  help: /^(hi|hello|hey|hai|help|good (morning|afternoon|evening))\b|\bwhat can you (do|answer)\b|\bhow (do|can) i use\b|^\?$/,
  thanks: /^(thanks|thank you|thx|ok|okay|great|cool|nice|super)\b/,
  holiday: /\b(holidays?|festivals?|calendar|days? off|working sunday)\b/,
  birthday: /\b(birthdays?|bday|born|dob|date of birth)\b/,
  leave: /\b(leaves?|vacation|time off|leave requests?)\b/,
  approval: /\b(approve|approval|pending requests?|requests? (waiting|pending)|to review)\b/,
  tasks: /\b(tasks?|assignments?|overdue|deadlines?|due|working on)\b/,
  tasksWeak: /\b(works?|jobs?|completed?|finished|done|pending|in progress|ongoing|not started)\b/,
  attendance: /\b(attendance|present|absent|check ?in|checked ?in|check ?out|checked ?out|checkin|checkout|came|come|late|hours|worked|working|punch(ed)? ?in|not marked|arrived?|in time|out time|login time|presence)\b/,
  info: /\b(phone|mobile|contact|email|e mail|mail|department|dept|designation|position|role|joined|joining|joiners?|new hires?|join date|details?|info|information|profile|who is|about)\b/,
  // "and last month?", "what about Priya?": same question as before, with a new person or period
  followUp: /^(and|also|what about|how about|same for|then|now for|ok and)\b/,
  employees: /\b(employees?|staff|people|members?|headcount|team size)\b/,
  rank: /\b(most|top|best|highest|leaderboard|ranking|rank|star|maximum|max)\b/,
}

const TASK_STATUS = [
  ['open', /\b(open|incomplete|remaining|unfinished|not (yet )?(completed|complete|done|finished)|active|left|still pending|to do|todo)\b/],
  ['overdue', /\b(overdue|late|missed|past due|delayed|crossed)\b/],
  ['due', /\b(due|deadlines?)\b/],
  ['completed', /\b(completed?|finished|done|closed|completion)\b/],
  ['ongoing', /\b(in progress|ongoing|on going|working on|started)\b/],
  ['notstarted', /\b(not started|yet to start|not yet started|untouched)\b/],
  ['open', /\bpending\b/],
]

const ATT_SUB = [
  ['nocheckout', /\b(no check ?out|not checked ?out|forgot (to )?check ?out|without check ?out|missing check ?out|didnt check ?out|did not check ?out|havent checked ?out|still working|working now|not yet checked ?out)\b/],
  ['absent', /\b(absent|absentees?|not (come|came|checked ?in|marked|present|in)|didnt (come|check ?in)|did not (come|check ?in)|missing|no show|yet to (come|check ?in)|havent (come|checked ?in))\b/],
  ['late', /\b(late|latest|last to (come|arrive))\b/],
  ['early', /\b(early|earliest|first to (come|arrive))\b/],
  ['present', /\b(present|came|come|checked ?in|check ?in|checkin|arrived?|in office|at work|working|who is in)\b/],
]

const INFO_FIELDS = [
  ['phone', /\b(phone|mobile|contact|call|number)\b/],
  ['email', /\b(e ?mail|mail|contact)\b/],
  ['dept', /\b(department|dept)\b/],
  ['designation', /\b(designation|position|role|job title|title)\b/],
  ['joined', /\b(joined|joining|join date|since when|how long|experience)\b/],
  ['dob', /\b(dob|date of birth|birthday|born|age)\b/],
  ['id', /\b(employee id|emp id|id)\b/],
]

const PRONOUN = /\b(he|she|him|her|his|hers|they|them|their|same person|that person|this person)\b/
const EVERYONE = /\b(everyone|everybody|all employees|all staff|whole team|entire team|team|all of them|overall|company)\b/

export function parse(input, { today: t, employees = [], ctx = null }) {
  const lower = input.toLowerCase()
  const s = words(norm(input))
  const tokens = s.split(' ').filter(Boolean)
  const range = parseRange(lower.replace(/[’']/g, ''), t) || parseRange(s, t)

  // Departments named in the question
  const depts = [...new Set(employees.map((e) => e.department).filter(Boolean))]
  const dept = depts.find((d) => (' ' + s + ' ').includes(' ' + words(norm(d)) + ' ')) || null
  const deptTokens = new Set(depts.flatMap((d) => words(norm(d)).split(' ')))

  // Employees named in the question (department words are not names)
  const nameTokens = tokens.filter((tk) => !deptTokens.has(tk) || employees.some((e) => (e.employee_id || '').toLowerCase() === tk))
  let found = matchEmployees(nameTokens, employees)
  // Prefer active employees when an inactive one has the same name
  if (found.length > 1 && found.some((e) => e.active)) found = found.filter((e) => e.active)
  const known = new Set([...deptTokens, ...employees.flatMap((e) => norm(e.name || '').split(' '))])
  const unknownName = found.length ? null : unknownNameIn(tokens, known)

  const has = (re) => re.test(s)
  let intent = null
  const bareFollowUp = ctx?.intent && !['help', 'thanks'].includes(ctx.intent) && has(RX.followUp) &&
    !has(RX.tasks) && !has(RX.attendance) && !has(RX.leave) && !has(RX.holiday) && !has(RX.birthday) &&
    !has(/\b(phone|mobile|contact|email|mail|department|designation|position|role|joined|details?|info|profile)\b/)
  if (bareFollowUp) intent = null
  else if (has(RX.help) && tokens.length <= 6 && !found.length) intent = 'help'
  else if (has(RX.thanks) && tokens.length <= 4) intent = 'thanks'
  else if (has(RX.birthday)) intent = found.length && !has(/\bbirthdays\b/) ? 'info' : 'birthday'
  else if (has(RX.holiday)) intent = 'holiday'
  else if (has(RX.leave) || (has(RX.approval) && !has(RX.tasks))) intent = 'leave'
  else if (has(RX.tasks)) intent = 'tasks'
  else if (has(RX.attendance)) intent = 'attendance'
  else if (has(RX.tasksWeak)) intent = 'tasks'
  else if (has(RX.info) || has(RX.employees) || dept) intent = 'info'

  const all = has(EVERYONE)
  let emp = found.length === 1 ? found[0] : null
  const choices = found.length > 1 ? found.slice(0, 6) : []

  // Follow-ups: "and last month?", "what about Priya?", "his attendance"
  let followUp = false
  if (ctx && !choices.length) {
    if (!emp && !all && !dept && PRONOUN.test(s) && ctx.emp) emp = ctx.emp
    // A name on its own starts a new question (a summary of that person), unless it is phrased as a follow-up.
    // Holidays and birthday lists are not about one person, so a name never continues them.
    const personal = !['help', 'thanks', 'holiday', 'birthday'].includes(ctx.intent)
    const continues = range || dept || all || (emp && personal && has(RX.followUp))
    if (!intent && continues && ctx.intent && !['help', 'thanks'].includes(ctx.intent)) {
      intent = ctx.intent
      followUp = true
    }
  }
  if (!intent && emp) intent = 'summary'

  const base = followUp ? ctx : {}
  const q = {
    intent,
    emp: followUp ? (emp || (all || dept ? null : base.emp) || null) : emp,
    dept: dept || (followUp && !emp && !all ? base.dept : null) || null,
    all,
    choices,
    unknownName,
    range: range || (followUp ? base.range : null) || null,
    rank: has(RX.rank),
    status: null,
    sub: null,
    fields: [],
  }

  if (intent === 'tasks') {
    q.status = TASK_STATUS.find(([, re]) => has(re))?.[0] || (followUp ? base.status : null) || null
  }
  if (intent === 'attendance') q.sub = ATT_SUB.find(([, re]) => has(re))?.[0] || (followUp ? base.sub : null) || null
  if (intent === 'leave') {
    q.sub = has(/\b(pending|waiting|approve|approval|requests?|to review)\b/) ? 'pending'
      : has(/\bon leave\b|\bwho\b|\btaking\b|\baway\b/) ? 'on'
      : has(/\brejected\b/) ? 'rejected'
      : (followUp ? base.sub : null)
  }
  if (intent === 'info') {
    q.fields = INFO_FIELDS.filter(([, re]) => has(re)).map(([k]) => k)
    q.sub = emp ? null
      : has(/\b(joiners?|new hires?|newly joined|joined|joining)\b/) ? 'joiners'
      : has(/\b(how many|number of|count|headcount|total)\b/) ? 'count' : null
  }
  if (intent === 'holiday' && has(/\b(is|was|will)\b.*\b(holiday|off|working)\b/) && range?.single) q.sub = 'check'
  return q
}
