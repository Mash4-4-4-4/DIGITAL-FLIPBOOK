import { useState } from 'react';
import styles from './AuthSheet.module.css';

/** Logs in or registers with cookie sessions; credentials travel only over same-origin HTTPS in production. */
export function AuthSheet() {
  const [mode,setMode] = useState<'login'|'register'>('login'), [email,setEmail] = useState(''), [password,setPassword] = useState(''), [message,setMessage] = useState('');
  const submit = async () => {
    try { const response=await fetch(`${import.meta.env.VITE_API_URL ?? 'http://localhost:3001'}/auth/${mode==='login'?'login':'register'}`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})}); const body=await response.json() as {error?:{message:string}}; if(!response.ok)throw new Error(body.error?.message ?? 'Account request failed.'); setMessage('You are signed in.'); window.dispatchEvent(new Event('signed-in')); }
    catch(error) { setMessage(error instanceof Error ? error.message : 'The server is waking up.'); }
  };
  return <div className={styles.auth}><h2>{mode==='login'?'Sign in':'Create an account'}</h2><input type="email" autoComplete="email" placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} /><input type="password" autoComplete={mode==='login'?'current-password':'new-password'} placeholder="Password (8 characters minimum)" value={password} onChange={e=>setPassword(e.target.value)} /><button onClick={()=>void submit()}>{mode==='login'?'Sign in':'Register'}</button><button className={styles.switch} onClick={()=>setMode(mode==='login'?'register':'login')}>{mode==='login'?'Create account':'Already registered? Sign in'}</button><p>{message}</p></div>;
}
