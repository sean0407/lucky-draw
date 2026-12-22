'use client';
import { useEffect, useState } from 'react';
import { call, errText, useApp, useMounted } from './ui';

export function Login({ next, google, mail, failed }: { next: string; google: boolean; mail: boolean; failed: boolean }) {
  const { t, locale } = useApp(), [email, setEmail] = useState(''), [sent, setSent] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(failed ? t.loginFailed : ''), ready = useMounted();
  async function send(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    // 直接讀欄位：載入完成前就填好（含自動填入）的內容也算數
    const email = String(new FormData(e.currentTarget as HTMLFormElement).get('email')).trim(); setEmail(email);
    try { await call('/api/login', 'POST', { email, next, locale }); setSent(true); } catch (e) { setErr(errText(t, e)); } finally { setBusy(false); }
  }
  async function viaGoogle() {
    setBusy(true); setErr('');
    try { const r = await call<{ url: string }>('/api/auth/sign-in/social', 'POST', { provider: 'google', callbackURL: next, errorCallbackURL: `/${locale}/login?error=1` }); location.assign(r.url); }
    catch (e) { setErr(errText(t, e)); setBusy(false); }
  }
  return <main className="page login"><h1>{t.login}</h1>
    {sent ? <div role="status" tabIndex={-1} ref={e => e?.focus()}><p>{t.mailSent(email)}</p><p className="mute">{t.mailSentHint}</p><button className="btn" onClick={() => setSent(false)}>{t.mailAgain}</button></div> : <>
      <p className="mute">{t.loginLead}</p>
      {google && <button className="btn" onClick={viaGoogle} disabled={busy}>{t.loginGoogle}</button>}
      {mail && <form onSubmit={send}><div className="field"><label htmlFor="email">{t.email}</label><input id="email" name="email" type="email" autoComplete="email" required maxLength={254} defaultValue={email} /></div><button className="go" disabled={busy || !ready}>{t.loginMail}</button></form>}
      {!google && !mail && <p>{t.loginOff}</p>}
    </>}
    <p className="warn" role="alert">{err}</p>
  </main>;
}

export function VerifyLogin() {
  const { t, locale, user } = useApp(), [q, setQ] = useState<URLSearchParams | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  // 讀完就從網址拿掉，不留在瀏覽紀錄
  useEffect(() => { setQ(x => x ?? new URLSearchParams(location.hash.slice(1))); history.replaceState(null, '', location.pathname); }, []);
  const email = q?.get('email') ?? '', token = q?.get('token');
  async function go() {
    setBusy(true); setErr('');
    try { await call('/api/login/verify', 'POST', { token, email }); const n = q!.get('next') ?? ''; location.assign(/^\/(zh-TW|en)([/?]|$)/.test(n) && !n.includes('//') ? n : `/${locale}/campaigns`); }
    catch (e) { setErr(errText(t, e)); setBusy(false); }
  }
  return <main className="page login"><h1>{t.verifyTitle}</h1>{q && (!token || !email) ? <><p>{t.loginFailed}</p><a className="btn" href={`/${locale}/login`}>{t.loginAgain}</a></> : <><p>{t.verifyAs} <b>{email}</b></p>{user && user !== email && <p className="warn">{t.verifySwitch(user)}</p>}<button className="go" onClick={go} disabled={!q || busy}>{t.verifyGo}</button></>}
    <p className="warn" role="alert">{err}</p>{err && <a className="btn" href={`/${locale}/login`}>{t.loginAgain}</a>}</main>;
}
