'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { callRpc, Modal } from '@/components/client';
import { heError } from '@/lib/errors';

const ST: Record<string, [string, string]> = {
  hacked: ['חשד לפריצה', 'bad'], error: ['תקלה', 'bad'], down: ['לא עולה', 'warn'], empty: ['עולה - ריק', 'warn'],
  building: ['בבנייה', 'muted'], redirect: ['מפנה לאתר אחר', 'cyan'], active: ['פעיל', 'ok'], unknown: ['לא נבדק', 'muted'],
};
const KIND: Record<string, string> = { client: 'אתר לקוח', ours: 'שלנו', staging: 'סביבת פיתוח / גיבוי' };
const DEC: Record<string, string> = { keep: 'להשאיר', check: 'לבדוק', delete: 'למחוק', deleted: 'נמחק' };
const FILTERS: [string, string, (s: any) => boolean][] = [
  ['all', 'הכל', () => true],
  ['problems', 'בעיות', (s) => ['hacked', 'error', 'down', 'empty'].includes(s.status)],
  ['active', 'פעילים', (s) => s.status === 'active'],
  ['staging', 'סביבות פיתוח', (s) => s.kind === 'staging'],
  ['ask', 'לבירור תשלום', (s) => s.payment_status === 'ask'],
  ['unpaid', 'לא שילמו', (s) => s.payment_status === 'unpaid'],
  ['renew', 'תשלום ב-60 יום', (s) => s.payment_status === 'paid' && !!s.renewal_date && daysTo(s.renewal_date) <= 60],
  ['cleanup', 'מועמדים למחיקה', (s) => !!s.cleanup],
  ['delete', 'סומנו למחיקה', (s) => s.decision === 'delete'],
];
const gb = (mb: number) => mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
const daysTo = (d: string) => Math.round((new Date(d).getTime() - Date.now()) / 86400000);
const fmtDate = (d?: string) => d ? d.split('-').reverse().join('/') : '';

function Pay({ s }: { s: any }) {
  if (s.payment_status === 'ask') return <span className="badge warn">שילם על השנה הנוכחית?</span>;
  if (s.payment_status === 'unpaid') return <span className="badge bad">לא שילם · היה לשלם ב-{fmtDate(s.renewal_date)}</span>;
  if (s.payment_status === 'paid' && s.renewal_date) { const d = daysTo(s.renewal_date);
    return <span className={`badge ${d < 0 ? 'bad' : d <= 60 ? 'yellow' : 'ok'}`}>תשלום אחסון הבא {fmtDate(s.renewal_date)}</span>; }
  return null;
}

// Every site on our hosting (uPress): status, owner, phone, disk, and a cleanup decision per site.
// Nothing here deletes a site: a "delete" decision only marks it for the list that Tal acts on.
export function Hosting({ rows, clients }: { rows: any[]; clients: { id: string; name: string }[] }) {
  const r = useRouter();
  const [f, setF] = useState('all'); const [q, setQ] = useState(''); const [busy, setBusy] = useState(''); const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<any>(null); const [form, setForm] = useState<any>({});
  const fn = FILTERS.find((x) => x[0] === f)![2];
  const shown = useMemo(() => rows.filter(fn).filter((s) => !q.trim() || [s.domain, s.owner_name, s.phone, s.client_name].some((v) => (v ?? '').toLowerCase().includes(q.trim().toLowerCase()))), [rows, f, q]);
  const disk = rows.reduce((a, s) => a + (s.disk_mb ?? 0), 0);
  const marked = rows.filter((s) => s.decision === 'delete');
  const stats: [string, string | number][] = [
    ['אתרים', rows.length], ['פעילים', rows.filter((s) => s.status === 'active').length],
    ['לא עולים', rows.filter((s) => s.status === 'down').length], ['פריצה / תקלה', rows.filter((s) => ['hacked', 'error'].includes(s.status)).length],
    ['נפח כולל', gb(disk)], ['סומנו למחיקה', marked.length ? `${marked.length} · ${gb(marked.reduce((a, s) => a + (s.disk_mb ?? 0), 0))}` : 0],
  ];
  async function save(id: string, p: Record<string, unknown>) {
    setBusy(id); setMsg('');
    try { await callRpc('office_hosted_site_update', { p_id: id, p }); r.refresh(); return true; } catch (e) { setMsg(heError(e)); return false; } finally { setBusy(''); }
  }
  async function copyMarked() {
    await navigator.clipboard.writeText(marked.map((s) => s.domain).join('\n')); setMsg(`הועתקו ${marked.length} דומיינים`);
  }
  return <>
    <div className="hero"><h1>אתרים <span className="mark">באחסון</span></h1>
      <p>כל האתרים שיושבים אצלנו ב-uPress: האם הם עולים, של מי הם, טלפון, מתי נוספו ומה הנפח שלהם. ההחלטות כאן (להשאיר, לבדוק, למחוק) הן סימון בלבד. שום אתר לא נמחק מהמסך הזה.</p>
      <a className="btn sm y" href="/hosting/payments">תשלומי אחסון</a></div>
    <div className="wb-stats">{stats.map(([l, v]) => <div key={l}><b>{v}</b><small>{l}</small></div>)}</div>
    <div className="card">
      <div className="hs-bar">
        <div className="hs-chips" role="tablist">{FILTERS.map(([k, l, t]) => <button key={k} role="tab" aria-selected={f === k} className={`chip${f === k ? ' on' : ''}`} onClick={() => setF(k)}>{l} <small>{rows.filter(t).length}</small></button>)}</div>
        <input type="search" placeholder="חיפוש לפי דומיין, בעלים או טלפון" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {f === 'delete' && marked.length > 0 && <div className="hs-note"><span>אלה האתרים שסימנת למחיקה. המחיקה עצמה נעשית ב-uPress, ורק אחרי שמורידים גיבוי.</span><button className="btn sm ghost" onClick={copyMarked}>העתק רשימה</button></div>}
      {msg && <p className="small">{msg}</p>}
      <div className="hs-list">{shown.map((s) => { const [l, t] = ST[s.status] ?? [s.status, 'muted'];
        return <div key={s.id} className={`hs-row${s.decision === 'delete' ? ' del' : ''}`}>
          <div className="hs-main">
            <a href={`https://${s.domain}`} target="_blank" rel="noreferrer" dir="ltr"><b>{s.domain}</b></a>
            <small>{[s.owner_name, s.client_name && `לקוח: ${s.client_name}`].filter(Boolean).join(' · ') || 'בעלים לא ידוע'}</small>
            {s.status_note && <small className="hs-why">{s.status_note}</small>}
          </div>
          <div className="hs-meta">
            <span className={`badge ${t}`}>{l}</span>
            <small>{KIND[s.kind] ?? s.kind}</small>
            {s.phone ? <a href={`tel:${s.phone.replace(/[^\d+*]/g, '')}`} dir="ltr">{s.phone}</a> : <small>אין טלפון</small>}
            <small>נוסף {fmtDate(s.added_at)}{s.disk_mb != null && ` · ${gb(s.disk_mb)}`}</small>
            <Pay s={s} />
          </div>
          <div className="hs-act">
            {['ask', 'paid', 'unpaid'].includes(s.payment_status) && <div className="hs-pay" role="group" aria-label={`תשלום אחסון ${s.domain}`}>
              <button className={`btn sm ${s.payment_status === 'paid' ? 'y' : 'ghost'}`} disabled={busy === s.id} onClick={() => save(s.id, { payment: 'paid' })}>שילם</button>
              <button className={`btn sm ${s.payment_status === 'unpaid' ? 'y' : 'ghost'}`} disabled={busy === s.id} onClick={() => save(s.id, { payment: 'unpaid' })}>לא שילם</button></div>}
            {s.cleanup && !s.decision && <span className={`badge ${s.cleanup === 'safe' ? 'yellow' : 'muted'}`}>{s.cleanup === 'safe' ? 'מומלץ למחיקה' : 'לבדוק לפני מחיקה'}</span>}
            <select aria-label={`החלטה עבור ${s.domain}`} value={s.decision ?? ''} disabled={busy === s.id} onChange={(e) => save(s.id, { decision: e.target.value })}>
              <option value="">החלטה…</option>{Object.entries(DEC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <button className="btn sm ghost" onClick={() => { setOpen(s); setForm({ owner_name: s.owner_name ?? '', phone: s.phone ?? '', client_id: s.client_id ?? '', notes: s.notes ?? '' }); }}>פרטים</button>
          </div>
        </div>; })}
        {!shown.length && <p className="muted">אין אתרים שמתאימים לסינון.</p>}</div>
    </div>
    <Modal open={!!open} onClose={() => setOpen(null)} label="פרטי אתר">
      {open && <div className="f"><h2 dir="ltr">{open.domain}</h2>
        <label>בעל האתר / העסק<input value={form.owner_name} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} /></label>
        <label>טלפון<input dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
        <label>לקוח במערכת<select value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })}><option value="">לא משויך</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>הערות<textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
        {open.contact_source === 'archive' && <p className="small muted">הבעלים והטלפון נלקחו מעותק ישן של האתר בארכיון האינטרנט, כי האתר עצמו לא עולה.</p>}
        <div className="row"><button className="btn y" disabled={busy === open.id} onClick={async () => { if (await save(open.id, form)) setOpen(null); }}>שמור</button></div></div>}
    </Modal>
  </>;
}
