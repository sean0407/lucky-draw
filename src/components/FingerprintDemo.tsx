'use client';
import { useDeferredValue, useMemo, useState } from 'react';
import { hash } from '@/lib/draw';
import { Print } from './kit';
import { useApp } from './ui';

// 改名單就看得到指紋變化。只在瀏覽器裡算，不會送出
export function FingerprintDemo() {
  const { t } = useApp(), [s, set] = useState(t.demoNames), late = useDeferredValue(s), was = useMemo(() => hash(t.demoNames).slice(0, 24), [t]), now = useMemo(() => hash(late).slice(0, 24), [late]);
  return <section className="card"><div className="field"><label htmlFor="fd">{t.demoLabel}</label><textarea id="fd" rows={3} maxLength={300} value={s} onChange={e => set(e.target.value)} /></div><Print label={t.fList} now={now} was={was} /><p className={'answer' + (now === was ? '' : ' warn')} role="status">{now === was ? t.demoSame : t.demoDiff}</p></section>;
}
