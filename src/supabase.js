import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
)

// Employee ID is turned into a hidden email, because Supabase logs in with email.
export const idToEmail = (id) => `${id.trim().toLowerCase()}@hr.example.com`

const TZ = 'Asia/Kolkata'
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ })
export const fmtTime = (t) =>
  t ? new Date(t).toLocaleTimeString('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '-'

// 'YYYY-MM' -> ['YYYY-MM-01', ...]
export const daysOfMonth = (m) => {
  const [y, mo] = m.split('-').map(Number)
  const n = new Date(y, mo, 0).getDate()
  return Array.from({ length: n }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`)
}

// Returns a label if the date is a day off, otherwise null.
// Sundays are off unless the calendar marks them as 'working'.
export function isOff(d, cal) {
  const c = cal[d]
  if (c?.type === 'holiday') return c.title || 'Holiday'
  if (c?.type === 'working') return null
  return new Date(d + 'T00:00:00').getDay() === 0 ? 'Sunday' : null
}

// Calendar entry types, in the order the admin picks from.
// timed: the entry can have a start time (and so gets reminders); a date can have any number of these.
// day: the entry decides attendance for its date; a date has at most one of these.
export const CAL_TYPES = {
  holiday: { label: 'Holiday', option: 'Holiday (day off)', tone: 'warn', day: true },
  meeting: { label: 'Meeting', option: 'Meeting', tone: 'info', timed: true },
  event: { label: 'Event', option: 'Event / note', tone: 'info', timed: true },
  other: { label: 'Other', option: 'Other', tone: '', timed: true },
  'half-day': { label: 'Half day', option: 'Half day', tone: 'warn', day: true },
  working: { label: 'Working day', option: 'Working day (overrides Sunday)', tone: '', day: true },
}
export const calType = (t) => CAL_TYPES[t] || CAL_TYPES.other
export const isDayType = (t) => !!CAL_TYPES[t]?.day

// date -> its day-type entry (holiday / half-day / working). This is the `cal` that isOff and statusOf read.
export const dayMap = (rows) => Object.fromEntries((rows || []).filter((x) => isDayType(x.type)).map((x) => [x.date, x]))
// Order within a date: the day-type entry first, then by time (entries without a time last).
export const calOrder = (a, b) =>
  a.date.localeCompare(b.date) || isDayType(b.type) - isDayType(a.type) || (a.time || '99').localeCompare(b.time || '99')
// date -> all its entries, in calOrder.
export const byDate = (rows) => {
  const m = {}
  ;[...(rows || [])].sort(calOrder).forEach((x) => (m[x.date] ||= []).push(x))
  return m
}

// '14:00:00' -> '2:00 pm'
export const fmtClock = (t) => {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}
// A calendar entry's start as a Date (the time is India time).
export const calStart = (c) => new Date(`${c.date}T${c.time.slice(0, 5)}:00+05:30`)

// "Coming up" on the dashboards shows this many items; the rest are counted with a link to the calendar.
export const UPCOMING_SHOWN = 3
// A calendar entry still to come: from today on, not a working-day marker,
// and not a timed entry whose start has already passed.
export const isUpcoming = (c, t) => c.date >= t && c.type !== 'working' && !(c.time && calStart(c) <= new Date())

// A calendar entry as a "Coming up" list item, labelled by its type.
export function calItem(c) {
  const { label, tone } = calType(c.type)
  return { key: 'c' + c.id, date: c.date, type: c.type, time: c.time, title: c.title || label, sub: label, tone }
}

// Attendance rules (hours = check-out minus check-in, lunch hour included):
//   9h or more -> Present, 4h up to 9h -> Half day, under 4h -> Absent.
// On a calendar 'half-day', 4h or more counts as Present.
export const FULL_DAY_HOURS = 9
export const HALF_DAY_HOURS = 4

export const workedHours = (att) =>
  att?.check_in && att?.check_out ? (new Date(att.check_out) - new Date(att.check_in)) / 36e5 : null

// 8.5 -> '8h 30m'. Rounds down so it never shows more than was worked.
export const fmtHours = (h) => {
  if (h == null) return '-'
  const m = Math.max(0, Math.floor(h * 60))
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

function statusFromHours(d, att, cal) {
  if (!att.check_out) return d === today() ? 'Working' : 'No check-out'
  const h = workedHours(att)
  const full = cal[d]?.type === 'half-day' ? HALF_DAY_HOURS : FULL_DAY_HOURS
  if (h >= full) return 'Present'
  if (h >= HALF_DAY_HOURS) return 'Half day'
  return 'Absent'
}

export function statusOf(d, att, leaves, cal) {
  if (att) return statusFromHours(d, att, cal)
  if (leaves.some((l) => l.status === 'approved' && l.from_date <= d && d <= l.to_date)) return 'Leave'
  const off = isOff(d, cal)
  if (off) return off
  if (d > today()) return ''
  if (d === today()) return 'Not marked'
  return 'Absent'
}

export const tagClass = (s) =>
  'tag ' + (s === 'Present' ? 'ok'
    : s === 'Absent' || s === 'No check-out' ? 'bad'
    : s === 'Leave' || s === 'Not marked' || s === 'Half day' ? 'warn' : '')

// For <input type="time">: timestamp -> 'HH:MM' in India time, and back.
export const toTimeInput = (t) =>
  t ? new Date(t).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''
export const fromTimeInput = (date, hhmm) => (hhmm ? new Date(`${date}T${hhmm}:00+05:30`).toISOString() : null)
