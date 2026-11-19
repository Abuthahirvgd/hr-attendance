import { useState } from 'react'
import { supabase } from './supabase.js'

export const Tabs = ({ tabs, tab, setTab }) => (
  <nav>
    {tabs.map(([k, l]) => (
      <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
    ))}
  </nav>
)

export function ChangePassword() {
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState('')
  async function go(e) {
    e.preventDefault()
    if (pw.length < 6) return setMsg('Use at least 6 characters')
    const { error } = await supabase.auth.updateUser({ password: pw })
    setMsg(error ? error.message : 'Password changed')
    setPw('')
  }
  return (
    <form onSubmit={go} className="card">
      <h3>Change password</h3>
      <input type="password" placeholder="New password" value={pw} onChange={(e) => setPw(e.target.value)} />
      <button>Save password</button>
      <p>{msg}</p>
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
