'use client';
import { ENTRY, save, stamp, tidy } from '@/lib/localdata';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { dict, type Locale } from '@/lib/i18n';

type ToastMsg = { text: string; action?: { label: string; run: () => void } };
const Ctx = createContext<{ locale: Locale; user: string; accounts: boolean; youtube: boolean; toast: (t: string, action?: ToastMsg['action']) => void }>(null!);
export function Providers({ locale, user, accounts, youtube, children }: { locale: Locale; user: string; accounts: boolean; youtube: boolean; children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const toast = useCallback((text: string, action?: ToastMsg['action']) => { setMsg({ text, action }); clearTimeout(timer.current); timer.current = setTimeout(() => setMsg(null), action ? 7000 : 2600); }, []);
  useEffect(() => tidy(), []);
  const v = useMemo(() => ({ locale, user, accounts, youtube, toast }), [locale, user, accounts, youtube, toast]);
  return <Ctx value={v}>{children}<div className={'toast' + (msg ? ' on' : '')} role="status">{msg?.text}{msg?.action && <button onClick={() => { msg.action!.run(); setMsg(null); }}>{msg.action.label}</button>}</div></Ctx>;
}
export const useApp = () => { const c = useContext(Ctx); return { ...c, t: dict(c.locale) }; };

export class CallError extends Error { constructor(public code: string) { super(code); } }
export async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(url, { method, ...(body !== undefined && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }) }); }
  catch { throw new CallError('network'); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new CallError(j?.error ?? (r.status === 413 ? 'tooLarge' : 'server'));
  return j;
}
export const errText = (t: ReturnType<typeof useApp>['t'], e: unknown) => t.errors[e instanceof CallError ? e.code : 'server'] ?? t.errors.server;

export function useCopy() {
  const { t, toast } = useApp();
  return async (s: string) => { try { await navigator.clipboard.writeText(s); toast(t.copied); } catch { toast(t.copyFail); } };
}
export function download(name: string, text: string, type: string) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type }));
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// 防止試算表把內容當公式執行；加 BOM 讓 Excel 正確顯示中文
export const toCsv = (rows: string[][]) => '\uFEFF' + rows.map(r => r.map(s => '"' + (/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"').join(',')).join('\r\n');

export function useStored<T>(key: string, initial: T) {
  const [v, set] = useState<T>(initial), [ready, setReady] = useState(false), mark = useRef('');
  useEffect(() => { mark.current = stamp(); try { const s = localStorage.getItem(key); if (s) set(JSON.parse(s)); } catch {} setReady(true); }, [key]);
  useEffect(() => { if (!ready) return; const s = JSON.stringify(v); if (key.startsWith(ENTRY)) try { localStorage.setItem(key, s); } catch {} else save(key, s, mark.current); }, [key, v, ready]);
  return [v, set, ready] as const;
}
// 用看的人的當地時間。在台灣看中文頁不用再標時區；sec 給要核對先後順序的時間用
export function useTime(iso: string | number | null, sec = false) {
  const { locale } = useApp(), [s, set] = useState('');
  useEffect(() => { const zone = Intl.DateTimeFormat().resolvedOptions().timeZone; set(iso ? new Intl.DateTimeFormat(locale, { year: 'numeric', month: locale === 'en' ? 'short' : 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(sec && { second: '2-digit' }), ...((locale === 'en' || zone !== 'Asia/Taipei') && { timeZoneName: 'short' }) }).format(new Date(iso)) : ''); }, [iso, locale, sec]);
  return s;
}
export const Time = ({ at, sec }: { at: string | number | null; sec?: boolean }) => <>{useTime(at, sec)}</>;
export function Day({ at }: { at: string }) {
  const { locale } = useApp(), [s, set] = useState('');
  useEffect(() => set(new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(at))), [at, locale]);
  return <>{s}</>;
}
// 報名編號四碼一組，方便念和抄
export const showCode = (c: string) => c.toUpperCase().replace(/^(.{4})/, '$1-');
// 程式載入完才能送出：太早按會變成瀏覽器原生送出，資料會跑進網址
export function useMounted() { const [m, set] = useState(false); useEffect(() => set(true), []); return m; }
