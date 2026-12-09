// Vercel serverless function: lets an admin create and edit employees (including their password).
// Uses the secret service-role key, which must only live in Vercel environment variables.
import { createClient } from '@supabase/supabase-js'

// Employee ID is the login, stored as a hidden email (same rule as idToEmail in src/supabase.js).
const emailOf = (empId) => `${empId.toLowerCase()}@hr.example.com`
const text = (v) => (String(v ?? '').trim() || null)

// Checks the form fields shared by create and update. Returns { error } or { profile }.
function readProfile(b) {
  const employee_id = String(b.employee_id || '').trim().toUpperCase()
  if (!/^[A-Z0-9]{2,20}$/.test(employee_id)) return { error: 'Employee ID: 2-20 letters/numbers, no spaces' }
  const name = text(b.name)
  if (!name) return { error: 'Name is required' }
  const date = (v, label) => {
    if (!v) return null
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v))) throw new Error(`${label} is not a valid date`)
    return v
  }
  const email = text(b.email)?.toLowerCase() || null
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Email is not a valid address' }
  try {
    return {
      profile: {
        employee_id, name,
        designation: text(b.designation),
        department: text(b.department),
        phone: text(b.phone),
        dob: date(b.dob, 'Date of birth'),
        joined_on: date(b.joined_on, 'Joining date'),
        email,
      },
    }
  } catch (e) {
    return { error: e.message }
  }
}

const taken = (msg = '') => /already|duplicate|unique/i.test(msg)

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  })

  const token = (req.headers.authorization || '').replace('Bearer ', '')
  const { data: u } = await sb.auth.getUser(token)
  if (!u?.user) return res.status(401).json({ error: 'Please log in again' })
  const { data: me } = await sb.from('profiles').select('role,active').eq('id', u.user.id).single()
  if (me?.role !== 'admin' || !me.active) return res.status(403).json({ error: 'Admins only' })

  const b = req.body || {}

  if (b.action === 'create') {
    const { error: bad, profile } = readProfile(b)
    if (bad) return res.status(400).json({ error: bad })
    if (!b.password || b.password.length < 6) return res.status(400).json({ error: 'Password needs at least 6 characters' })
    if (!profile.joined_on) delete profile.joined_on // let the database default to today
    const { data, error } = await sb.auth.admin.createUser({
      email: emailOf(profile.employee_id),
      password: b.password,
      email_confirm: true,
    })
    if (error) return res.status(400).json({ error: taken(error.message) ? 'That Employee ID already exists' : error.message })
    const { error: e2 } = await sb.from('profiles').insert({ id: data.user.id, ...profile, role: 'employee' })
    if (e2) { await sb.auth.admin.deleteUser(data.user.id); return res.status(400).json({ error: e2.message }) }
    return res.json({ ok: true, id: data.user.id })
  }

  if (b.action === 'update') {
    const { data: cur } = await sb.from('profiles').select('id,role,employee_id').eq('id', b.id).single()
    if (!cur || cur.role !== 'employee') return res.status(404).json({ error: 'Employee not found' })
    const { error: bad, profile } = readProfile(b)
    if (bad) return res.status(400).json({ error: bad })
    if (b.password && b.password.length < 6) return res.status(400).json({ error: 'Password needs at least 6 characters' })

    // Login changes first: a new Employee ID means a new login email; a password is optional.
    const login = {}
    if (profile.employee_id !== cur.employee_id) login.email = emailOf(profile.employee_id)
    if (b.password) login.password = b.password
    if (Object.keys(login).length) {
      const { error } = await sb.auth.admin.updateUserById(cur.id, { ...login, email_confirm: true })
      if (error) return res.status(400).json({ error: taken(error.message) ? 'That Employee ID already exists' : error.message })
    }

    const { error: e2 } = await sb.from('profiles').update(profile).eq('id', cur.id)
    if (e2) {
      // Put the old login email back so the login still matches the saved Employee ID.
      if (login.email) await sb.auth.admin.updateUserById(cur.id, { email: emailOf(cur.employee_id), email_confirm: true })
      return res.status(400).json({ error: taken(e2.message) ? 'That Employee ID already exists' : e2.message })
    }
    return res.json({ ok: true })
  }

  return res.status(400).json({ error: 'Unknown action' })
}
