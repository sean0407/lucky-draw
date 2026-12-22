'use client';
import { useRef, useState, type CSSProperties } from 'react';
import { themeVars, type Brand } from '@/lib/color';
import { logo as shrinkLogo } from './shrink';
import { call, errText, useApp } from './ui';

export function BrandSettings({ initial }: { initial: Brand }) {
  const { t, toast } = useApp(), [b, setB] = useState(initial), [color, setColor] = useState(initial.color ?? '#c2102d'), [busy, setBusy] = useState(false), [err, setErr] = useState(''), file = useRef<HTMLInputElement>(null);
  async function run(f: () => Promise<Brand>) { setBusy(true); setErr(''); try { const x = await f(); setB(x); if (x.color) setColor(x.color); toast(t.savedState); } catch (e) { setErr(errText(t, e)); } finally { setBusy(false); } }
  async function logo(f: File | undefined) {
    if (!f) return;
    const b = await shrinkLogo(f).catch(() => null);
    if (!b) return setErr(t.errors.image);
    await run(async () => { const r = await fetch('/api/brand/logo', { method: 'PUT', body: b }).catch(() => null), j = await r?.json().catch(() => null); if (!r?.ok) throw Object.assign(new Error(), { code: j?.error }); return j; });
  }
  return <details className="fold brand"><summary>{t.brandTitle}<small>{t.brandHint}</small></summary>
    <div className="field"><label htmlFor="bc">{t.brandColor}</label><div className="row"><input id="bc" type="color" value={color} onChange={e => setColor(e.target.value)} /><button type="button" className="btn" disabled={busy || color === b.color} onClick={() => run(() => call('/api/brand', 'PUT', { color }))}>{t.brandSave}</button>{b.color && <button type="button" className="btn quiet" disabled={busy} onClick={() => run(async () => { const x = await call<Brand>('/api/brand', 'PUT', { color: null }); setColor('#c2102d'); return x; })}>{t.brandReset}</button>}</div><small>{t.brandColorHint}</small></div>
    <div className="field"><span className="lab">{t.brandLogo}</span><div className="row">{b.logo > 0 && <img className="logo-now" src={`/api/brand/logo?r=${b.logo}`} alt={t.brandLogoAlt} />}<button type="button" className="btn" disabled={busy} onClick={() => file.current!.click()}>{b.logo ? t.imageChange : t.imageAdd}</button>{b.logo > 0 && <button type="button" className="btn quiet" disabled={busy} onClick={() => run(() => call('/api/brand/logo', 'DELETE'))}>{t.remove}</button>}</div><input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { logo(e.target.files?.[0]); e.target.value = ''; }} /></div>
    <p className="warn" role="alert">{err}</p>
    <div className="sampler" style={themeVars(color) as CSSProperties}><div className="stagebit">{b.logo > 0 && <img src={`/api/brand/logo?r=${b.logo}`} alt="" />}<p>{t.brandSample}</p></div><span className="go" aria-hidden="true">{t.signupGo}</span></div>
  </details>;
}
