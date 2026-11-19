import { useEffect, useState } from 'react'
import { supabase, idToEmail } from './supabase.js'
import Employee from './Employee.jsx'
import Admin from './Admin.jsx'

function Login({ msg }) {
  const [id, setId] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState(msg || '')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    const { error } = await supabase.auth.signInWithPassword({ email: idToEmail(id), password: pw })
    if (error) setErr('Wrong Employee ID or password')
    setBusy(false)
  }

  return (
    <form className="card login" onSubmit={submit}>
      <h2>HR Attendance</h2>
      <label>Employee ID</label>
      <input value={id} onChange={(e) => setId(e.target.value)} autoCapitalize="characters" required />
      <label>Password</label>
      <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required />
      <button disabled={busy}>{busy ? 'Logging in...' : 'Log in'}</button>
      <p className="err">{err}</p>
    </form>
  )
}

export default function App() {
  const [session, setSession] = useState(undefined)
  const [profile, setProfile] = useState(null)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  const uid = session?.user?.id
  useEffect(() => {
    if (!uid) { setProfile(null); return }
    supabase.from('profiles').select('*').eq('id', uid).single().then(({ data }) => {
      if (!data || !data.active) {
        setMsg('This account is not active. Please contact the admin.')
        supabase.auth.signOut()
      } else setProfile(data)
    })
  }, [uid])

  if (session === undefined || (session && !profile)) return <p className="center">Loading...</p>
  if (!session) return <Login msg={msg} />

  return (
    <>
      <header>
        <b>{profile.name} ({profile.employee_id})</b>
        <button onClick={() => supabase.auth.signOut()}>Log out</button>
      </header>
      <main>{profile.role === 'admin' ? <Admin /> : <Employee me={profile} />}</main>
    </>
  )
}
