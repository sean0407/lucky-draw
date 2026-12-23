'use client';
import { useEffect, useRef, useState } from 'react';
import type { Batch } from '@/lib/draft';
import type { Chunk, Guild, Look, Person } from '@/lib/discord';
import { hash } from '@/lib/draw';
import { LIMITS } from '@/lib/types';
import { call, CallError, errText, useApp } from './ui';

const MAX_CALLS = 100;
export function DiscordImport({ add, before }: { add: (b: Omit<Batch, 'id'>) => void; before: () => Promise<unknown> }) {
  const { t, locale, toast } = useApp(), [guilds, setGuilds] = useState<Guild[] | null>(null), [open, setOpen] = useState(false);
  const [link, setLink] = useState(''), [info, setInfo] = useState<Look | null>(null), [mode, setMode] = useState<'reactors' | 'posters'>('reactors'), [pick, setPick] = useState(0), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [busy, setBusy] = useState(false), [n, setN] = useState(0), [err, setErr] = useState(''), alive = useRef(true), box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    alive.current = true;
    call<{ on: boolean; guilds: Guild[] }>('/api/discord').then(r => { if (r.on) setGuilds(r.guilds); }).catch(() => {});
    // 從 Discord 授權回來：說明結果，再把參數從網址拿掉
    const u = new URL(location.href), s = u.searchParams.get('discord');
    if (s) { setOpen(true); if (t.discordBack[s]) toast(t.discordBack[s]); u.searchParams.delete('discord'); history.replaceState(null, '', u); }
    return () => { alive.current = false; };
  }, [t, toast]);
  useEffect(() => { const up = open && box.current?.parentElement?.closest('details'); if (up) up.open = true; }, [open, guilds]); // 外層的「從社群匯入」也要打開
  if (!guilds) return null;
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(''); try { await f(); } catch (e) { setErr(errText(t, e)); } finally { setBusy(false); } };
  const connect = () => run(async () => { await before(); const { url } = await call<{ url: string }>('/api/discord/connect', 'POST', { next: location.pathname }); location.assign(url); });
  const off = (id: string) => run(async () => setGuilds((await call<{ guilds: Guild[] }>('/api/discord', 'DELETE', { id })).guilds));
  const read = () => run(async () => { const r = await call<Look>('/api/discord', 'POST', { step: 'look', link }); setInfo(r); setPick(0); setMode(r.reactions.length ? 'reactors' : 'posters'); });
  const go = () => run(async () => {
    const all = new Map<string, Person>(), e = info!.reactions[pick]?.emoji, at = new Date().toISOString();
    if (mode === 'posters' && !(from && to && from < to)) throw new CallError('discordRange');
    const range = mode === 'posters' ? { from: new Date(from).toISOString(), to: new Date(to).toISOString() } : { emoji: e };
    let cursor: string | null = null, i = 0; setN(0);
    // 讀到最後一頁才加入名單：中途失敗就整批不加，不會留下不完整的名單
    do {
      if (i++ >= MAX_CALLS || all.size > LIMITS.entries) throw new CallError('discordMany');
      const r: Chunk = await call<Chunk>('/api/discord', 'POST', { step: mode, link, cursor, ...range });
      if (!alive.current) return;
      for (const p of r.people) all.set(p.id, p);
      setN(all.size); cursor = r.next;
    } while (cursor);
    if (!all.size) throw new CallError('discordNone');
    // 來源用伺服器解析好的代碼，網址大小寫或寫法不同也不會認錯
    const src = info!.at, g = guilds.find(x => x.id === src.guild)?.name ?? 'Discord';
    // 名稱後面的代碼由完整的來源算出：同一個來源再匯入是更新，不同來源不會互相蓋掉
    const tail = hash(JSON.stringify([src.guild, src.channel, mode === 'reactors' && src.message, mode, range])).slice(0, 8);
    add({ label: mode === 'reactors' ? `${g} ${e.id ? `:${e.name}:` : e.name} #${tail}` : `${g} ${from.replace('T', ' ')} – ${to.replace('T', ' ')} #${tail}`, source: 'discord', at, entries: [...all.values()].map(p => ({ source: 'discord', id: p.id, name: p.name, text: p.text, time: null, tags: [] })) });
    setLink(''); setInfo(null);
  });
  return <details ref={box} className="fold dc" open={open} onToggle={e => setOpen(e.currentTarget.open)}><summary>{t.discordTitle}</summary>
    {guilds.length ? <ul className="batches">{guilds.map(g => <li key={g.id}><span className="grow"><b>{g.name}</b></span><button type="button" className="btn quiet" disabled={busy} aria-label={`${t.discordOffGo} ${g.name}`} onClick={() => off(g.id)}>{t.discordOffGo}</button></li>)}</ul> : <p>{t.discordIntro}</p>}
    <button type="button" className="btn" disabled={busy} onClick={connect}>{guilds.length ? t.discordMore : t.discordConnect}</button>
    {guilds.length > 0 && <form className="field" onSubmit={e => { e.preventDefault(); if (link.trim() && !busy) read(); }}><label htmlFor="dl">{t.discordLink}</label><div className="join"><input id="dl" type="text" inputMode="url" value={link} placeholder="https://discord.com/channels/…" disabled={busy} onChange={e => { setLink(e.target.value); setInfo(null); setErr(''); }} aria-describedby="dl-hint" /><button className="btn" disabled={busy || !link.trim()}>{t.discordRead}</button></div><small id="dl-hint">{t.discordLinkHint}</small></form>}
    {info && <fieldset disabled={busy}><legend>{t.discordWho}</legend>
      {info.message && <label className="check"><input type="radio" name="dm" checked={mode === 'reactors'} disabled={!info.reactions.length} onChange={() => setMode('reactors')} /><span>{t.discordReactors}{!info.reactions.length && <small>{t.discordNoReact}</small>}</span></label>}
      {mode === 'reactors' && <div className="chips" role="group" aria-label={t.discordEmoji}>{info.reactions.map((r, i) => <button type="button" key={i} aria-pressed={i === pick} onClick={() => setPick(i)}>{r.emoji.id ? `:${r.emoji.name}:` : r.emoji.name} {r.count.toLocaleString(locale)}</button>)}</div>}
      <label className="check"><input type="radio" name="dm" checked={mode === 'posters'} onChange={() => setMode('posters')} /><span>{t.discordPosters}<small>{t.discordPostersHint}</small></span></label>
      {mode === 'posters' && <div className="two"><div className="field"><label htmlFor="df">{t.discordFrom}</label><input id="df" type="datetime-local" value={from} onChange={e => setFrom(e.target.value)} /></div><div className="field"><label htmlFor="dt">{t.discordTo}</label><input id="dt" type="datetime-local" value={to} onChange={e => setTo(e.target.value)} /></div></div>}
      <button type="button" className="btn main" onClick={go}>{busy ? t.discordBusy(n) : t.discordGo}</button><small>{t.discordNote}</small>
    </fieldset>}
    <p className="warn" role="alert">{err}</p>
  </details>;
}
