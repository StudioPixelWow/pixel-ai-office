'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { callRpc } from '@/components/client';
import { heError } from '@/lib/errors';

const fmt = (d?: string) => d ? d.split('-').reverse().join('/') : '';
const daysTo = (d: string) => Math.round((new Date(d).getTime() - Date.now()) / 86400000);
// The next anniversary of the added date (the day the yearly payment falls).
const nextAnniv = (added: string) => { const a = new Date(added); const t = new Date(); t.setHours(0, 0, 0, 0);
  for (let n = 1; n < 80; n++) { const d = new Date(a); d.setFullYear(a.getFullYear() + n); if (d >= t) return d.toISOString().slice(0, 10); } return ''; };
const yearAgo = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 1); return d.toISOString().slice(0, 10); };
const ST: Record<string, string> = { down: 'לא עולה', error: 'תקלה', hacked: 'חשד לפריצה', empty: 'ריק', redirect: 'מפנה לאתר אחר', building: 'בבנייה' };

// Hosting payments dashboard: a yearly payment per client site from the day it was added to uPress.
// Tal answers "paid / not paid" for each site that is over a year old; one click or many at once.
export function Payments({ rows }: { rows: any[] }) {
  const r = useRouter();
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [sel, setSel] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<'ask' | 'upcoming' | 'unpaid' | 'paid'>('ask');
  const ask = rows.filter((s) => s.payment_status === 'ask');
  const unpaid = rows.filter((s) => s.payment_status === 'unpaid');
  const paid = rows.filter((s) => s.payment_status === 'paid');
  const upcoming = paid.filter((s) => s.renewal_date && daysTo(s.renewal_date) <= 60).sort((a, b) => a.renewal_date.localeCompare(b.renewal_date));
  const old = rows.filter((s) => s.added_at <= yearAgo()); const answered = old.filter((s) => s.payment_status !== 'ask').length;
  const list = useMemo(() => {
    const base = tab === 'ask' ? ask : tab === 'unpaid' ? unpaid : tab === 'upcoming' ? upcoming : paid;
    return tab === 'ask' ? [...base].sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || a.added_at.localeCompare(b.added_at)) : base;
  }, [rows, tab]);
  const working = list.filter((s) => s.status === 'active'); const broken = list.filter((s) => s.status !== 'active');

  async function mark(ids: string[], payment: 'paid' | 'unpaid' | 'ask') {
    if (!ids.length) return; setBusy(true); setMsg('');
    try { const x = await callRpc('office_hosted_sites_payment', { p_ids: ids, p_payment: payment }); setMsg(x.note); setSel(new Set()); r.refresh(); }
    catch (e) { setMsg(heError(e)); } finally { setBusy(false); }
  }
  const toggle = (id: string) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = (ids: string[]) => setSel((p) => { const all = ids.every((i) => p.has(i)); const n = new Set(p); ids.forEach((i) => all ? n.delete(i) : n.add(i)); return n; });

  const Group = ({ title, items }: { title: string; items: any[] }) => !items.length ? null : <section className="hp-group">
    <header><label className="hp-all"><input type="checkbox" checked={items.every((s) => sel.has(s.id))} onChange={() => toggleAll(items.map((s) => s.id))} /> {title} <small>{items.length}</small></label>
      {tab === 'ask' && <button className="btn sm ghost" disabled={busy} onClick={() => { if (window.confirm(`לסמן את כל ${items.length} האתרים ב"${title}" כמשלמים?`)) mark(items.map((s) => s.id), 'paid'); }}>כולם שילמו</button>}</header>
    {items.map((s) => <div key={s.id} className={`hp-row${sel.has(s.id) ? ' on' : ''}`}>
      <input type="checkbox" aria-label={`בחר ${s.domain}`} checked={sel.has(s.id)} onChange={() => toggle(s.id)} />
      <div className="hp-main"><a href={`https://${s.domain}`} target="_blank" rel="noreferrer" dir="ltr">{s.domain}</a>
        <small>{[s.owner_name, s.status !== 'active' && ST[s.status]].filter(Boolean).join(' · ')}</small></div>
      <div className="hp-date"><small>נוסף</small><b>{fmt(s.added_at)}</b></div>
      <div className="hp-date"><small>{s.payment_status === 'unpaid' ? 'היה לשלם' : s.payment_status === 'paid' ? 'תשלום הבא' : 'יום השנה הבא'}</small>
        <b className={s.payment_status === 'unpaid' || (s.renewal_date && daysTo(s.renewal_date) < 0) ? 'bad' : ''}>{fmt(s.renewal_date || nextAnniv(s.added_at))}</b></div>
      <div className="hp-btns">
        <button className={`btn sm ${s.payment_status === 'paid' ? 'y' : 'ghost'}`} disabled={busy} onClick={() => mark([s.id], 'paid')}>שילם</button>
        <button className={`btn sm ${s.payment_status === 'unpaid' ? 'bad-btn' : 'ghost'}`} disabled={busy} onClick={() => mark([s.id], 'unpaid')}>לא שילם</button>
      </div>
    </div>)}
  </section>;

  return <>
    <div className="hero"><h1>תשלומי <span className="mark">אחסון</span></h1>
      <p>כל לקוח משלם על אחסון פעם בשנה, מהיום שהאתר נוסף ל-uPress. באתרים שנוספו לפני פחות משנה התאריך נקבע לבד. בכל השאר מסמנים כאן אם שילם על השנה הנוכחית.</p>
      <Link className="btn sm ghost" href="/hosting">לכל האתרים באחסון</Link></div>
    <div className="wb-stats hp-stats">
      <button className={tab === 'ask' ? 'on' : ''} onClick={() => setTab('ask')}><b>{ask.length}</b><small>מחכים לתשובה שלך</small></button>
      <button className={tab === 'upcoming' ? 'on' : ''} onClick={() => setTab('upcoming')}><b>{upcoming.length}</b><small>תשלום ב-60 יום</small></button>
      <button className={tab === 'unpaid' ? 'on' : ''} onClick={() => setTab('unpaid')}><b>{unpaid.length}</b><small>לא שילמו</small></button>
      <button className={tab === 'paid' ? 'on' : ''} onClick={() => setTab('paid')}><b>{paid.length}</b><small>שילמו</small></button>
    </div>
    <div className="hp-progress" aria-label={`ענית על ${answered} מתוך ${old.length}`}><span style={{ width: `${old.length ? Math.round(answered / old.length * 100) : 0}%` }} /><small>ענית על {answered} מתוך {old.length} אתרים ותיקים</small></div>
    {sel.size > 0 && <div className="hp-bulk"><b>נבחרו {sel.size}</b>
      <button className="btn sm y" disabled={busy} onClick={() => mark([...sel], 'paid')}>שילמו</button>
      <button className="btn sm ghost" disabled={busy} onClick={() => mark([...sel], 'unpaid')}>לא שילמו</button>
      {tab !== 'ask' && <button className="btn sm ghost" disabled={busy} onClick={() => mark([...sel], 'ask')}>החזר לבירור</button>}
      <button className="btn sm ghost" onClick={() => setSel(new Set())}>ניקוי בחירה</button></div>}
    {msg && <p className="small">{msg}</p>}
    <div className="card">
      {tab === 'ask' && !ask.length ? <p className="muted">אין אתרים שמחכים לתשובה. 🎉</p> : <>
        <Group title="אתרים פעילים" items={working} />
        <Group title="אתרים שלא עובדים" items={broken} />
        {!list.length && <p className="muted">אין אתרים כאן.</p>}</>}
    </div>
  </>;
}
