'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { callRpc, Modal } from '@/components/client';
import { heError } from '@/lib/errors';

const COST: Record<string, [string, string]> = { free: ['חינם', 'ok'], paid: ['בתשלום', 'warn'], unknown: ['עלות לא אותרה', 'muted'] };
const KIND: Record<string, string> = { tender: 'מכרז', rfq: 'בקשה להצעת מחיר', framework: 'מכרז מסגרת', pool: 'מאגר ספקים', call: 'קול קורא' };
const INTEREST: Record<string, string> = { interested: 'מעניין', preparing: 'בהכנה', submitted: 'הוגש', pass: 'לא מתאים' };
const GROUPS = ['פרסום', 'דיגיטל', 'אתרים', 'וידאו', 'אוטומציה'];
const HOUR = 3600000;
const tz = { timeZone: 'Asia/Jerusalem' } as const;
const fmt = (d?: string) => d ? new Date(d).toLocaleString('he-IL', { ...tz, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const hoursTo = (d?: string) => d ? (new Date(d).getTime() - Date.now()) / HOUR : Infinity;
// Nearest binding moment: a mandatory step (registration, meeting, document purchase) or the submission deadline.
const nextAt = (t: any) => { const a = hoursTo(t.next_mandatory_at), b = hoursTo(t.deadline); return a > 0 && a < b ? { at: t.next_mandatory_at, h: a, step: true } : { at: t.deadline, h: b, step: false }; };
const left = (h: number) => h === Infinity ? '' : h < 0 ? 'עבר' : h < 24 ? `עוד ${Math.max(1, Math.round(h))} שעות` : `עוד ${Math.round(h / 24)} ימים`;
const ils = (n?: number | null) => n == null ? '' : `₪${Number(n).toLocaleString('he-IL')}`;
// Money always reads with ₪ on the left of the number, also inside right-to-left text.
const Money = ({ v }: { v?: string | null }) => v ? <bdi dir="ltr">{v}</bdi> : null;

const FILTERS: [string, string, (t: any) => boolean][] = [
  ['open', 'פעילים', (t) => t.status === 'active' && t.kind !== 'pool'],
  ['urgent', 'דחוף - 72 שעות', (t) => t.status === 'active' && nextAt(t).h <= 72],
  ['free', 'חינם', (t) => t.status === 'active' && t.cost_label === 'free'],
  ['paid', 'בתשלום', (t) => t.status === 'active' && t.cost_label === 'paid'],
  ['mine', 'סימנתי', (t) => !!t.interest && t.interest !== 'pass'],
  ['pools', 'מאגרי ספקים', (t) => t.status === 'active' && t.kind === 'pool'],
  ['check', 'לבדיקה ידנית', (t) => t.status === 'check'],
  ['closed', 'יצאו מהרשימה', (t) => ['closed', 'cancelled'].includes(t.status)],
];

// Tenders radar: filled every morning by the scheduled scan, only items verified at the official source.
// People mark interest and notes here; nothing on this screen registers, pays or submits anywhere.
export function Tenders({ rows, sources, lastScan }: { rows: any[]; sources: { total: number; with_url: number; checked_today: number } | null; lastScan: string | null }) {
  const r = useRouter();
  const [f, setF] = useState('open'); const [g, setG] = useState(''); const [q, setQ] = useState('');
  const [busy, setBusy] = useState(''); const [msg, setMsg] = useState(''); const [open, setOpen] = useState<any>(null); const [notes, setNotes] = useState('');
  const fn = FILTERS.find((x) => x[0] === f)![2];
  const shown = useMemo(() => rows.filter(fn).filter((t) => !g || t.service_group === g)
    .filter((t) => !q.trim() || [t.body, t.title, t.tender_no, t.region].some((v) => (v ?? '').toLowerCase().includes(q.trim().toLowerCase()))), [rows, f, g, q]);
  const active = rows.filter((t) => t.status === 'active' && t.kind !== 'pool');
  const stats: [string, string | number][] = [
    ['מכרזים פעילים', active.length], ['דחוף - 72 שעות', rows.filter(FILTERS[1][2]).length],
    ['חינם', active.filter((t) => t.cost_label === 'free').length], ['בתשלום', active.filter((t) => t.cost_label === 'paid').length],
    ['מאגרי ספקים', rows.filter(FILTERS[5][2]).length], ['ציון 80 ומעלה', active.filter((t) => (t.fit_score ?? 0) >= 80).length],
  ];
  async function save(id: string, p: Record<string, unknown>) {
    setBusy(id); setMsg('');
    try { await callRpc('office_tender_update', { p_id: id, p }); r.refresh(); return true; } catch (e) { setMsg(heError(e)); return false; } finally { setBusy(''); }
  }
  return <>
    <div className="hero"><h1>מכרזים <span className="mark">פתוחים</span></h1>
      <p>מכרזים, בקשות להצעת מחיר ומאגרי ספקים בתחומים שלנו מכל הארץ. הסריקה רצה כל בוקר ומכניסה לכאן רק מה שאומת באתר הרשמי של הגוף. המסך הזה לא נרשם, לא משלם ולא מגיש בשום מקום.</p>
      <small className="muted">{lastScan ? `סריקה אחרונה: ${fmt(lastScan)}` : 'עוד לא הייתה סריקה'}{sources ? ` · ${sources.total} גופים ברישום המקורות, ${sources.with_url} עם עמוד מכרזים` : ''}</small></div>
    <div className="wb-stats">{stats.map(([l, v]) => <div key={l}><b>{v}</b><small>{l}</small></div>)}</div>
    <div className="card">
      <div className="hs-bar">
        <div className="hs-chips" role="tablist">{FILTERS.map(([k, l, t]) => <button key={k} role="tab" aria-selected={f === k} className={`chip${f === k ? ' on' : ''}`} onClick={() => setF(k)}>{l} <small>{rows.filter(t).length}</small></button>)}</div>
        <input type="search" placeholder="חיפוש לפי גוף, נושא או מספר" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="hs-chips tn-groups">{['', ...GROUPS].map((x) => <button key={x || 'all'} className={`chip${g === x ? ' on' : ''}`} onClick={() => setG(x)}>{x || 'כל התחומים'}</button>)}</div>
      {msg && <p className="small">{msg}</p>}
      <div className="hs-list">{shown.map((t) => { const [cl, ct] = COST[t.cost_label] ?? COST.unknown; const n = nextAt(t); const urgent = t.status === 'active' && n.h <= 72;
        return <div key={t.id} className={`hs-row${urgent ? ' tn-urgent' : ''}`}>
          <div className="hs-main">
            <a href={t.url} target="_blank" rel="noreferrer"><b>{t.title}</b></a>
            <small>{[t.body, t.tender_no && `מס' ${t.tender_no}`, KIND[t.kind], t.region].filter(Boolean).join(' · ')}</small>
            {t.change_note && <small className="hs-why">עדכון: {t.change_note}</small>}
            {t.recommendation && <small className="hs-why">{t.recommendation}</small>}
          </div>
          <div className="hs-meta">
            <span className={`badge ${ct}`}>{cl}{t.cost_amount != null && <> · <Money v={ils(t.cost_amount)} /></>}</span>
            {t.guarantee && <small>ערבות <Money v={t.guarantee} /></small>}
            {n.at ? <small className={urgent ? 'tn-left' : ''}>{n.step ? 'שלב חובה' : 'הגשה'} {fmt(n.at)} · {left(n.h)}</small> : <small>{t.deadline_note || 'מועד לא פורסם'}</small>}
            {t.mandatory_steps && !n.step && <small>{t.mandatory_steps}</small>}
          </div>
          <div className="hs-act">
            {t.fit_score != null && <span className={`badge ${t.fit_score >= 80 ? 'ok' : t.fit_score >= 55 ? 'yellow' : 'muted'}`}>התאמה {t.fit_score}</span>}
            <select aria-label={`החלטה עבור ${t.title}`} value={t.interest ?? ''} disabled={busy === t.id} onChange={(e) => save(t.id, { interest: e.target.value })}>
              <option value="">סימון…</option>{Object.entries(INTEREST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <button className="btn sm ghost" onClick={() => { setOpen(t); setNotes(t.notes ?? ''); }}>פרטים</button>
          </div>
        </div>; })}
        {!shown.length && <p className="muted">אין מכרזים שמתאימים לסינון.</p>}</div>
    </div>
    <Modal open={!!open} onClose={() => setOpen(null)} label="פרטי מכרז">
      {open && <div className="f"><h2>{open.title}</h2>
        <p className="small muted">{[open.body, open.tender_no && `מס' ${open.tender_no}`, KIND[open.kind]].filter(Boolean).join(' · ')}</p>
        <dl className="tn-dl">
          {([
            ['מועד הגשה', open.deadline ? `${fmt(open.deadline)}${open.deadline_note ? ` (${open.deadline_note})` : ''}` : open.deadline_note],
            ['שלבי חובה', open.mandatory_steps], ['שאלות הבהרה עד', open.questions_until], ['דרך הגשה', open.submission_method],
            ['עלות השתתפות', [COST[open.cost_label]?.[0], open.cost_amount != null ? `\u2066${ils(open.cost_amount)}\u2069` : '', open.cost_note].filter(Boolean).join(' · ')], ['ערבות', open.guarantee ? `\u2066${open.guarantee}\u2069` : ''],
            ['תקציב', open.budget], ['תנאי סף', open.threshold], ['צעד הבא', open.next_step], ['התגלה דרך', open.discovered_via],
            ['נצפה לראשונה', open.first_seen?.split('-').reverse().join('/')], ['אומת לאחרונה', fmt(open.last_verified)],
          ] as [string, string | undefined][]).filter(([, v]) => !!v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        <div className="row">{open.url && <a className="btn sm y" href={open.url} target="_blank" rel="noreferrer">לפרסום הרשמי</a>}
          {open.verify_url && <a className="btn sm ghost" href={open.verify_url} target="_blank" rel="noreferrer">המסמך המאמת את המועד</a>}</div>
        <label>הערות שלנו<textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <div className="row"><button className="btn y" disabled={busy === open.id} onClick={async () => { if (await save(open.id, { notes })) setOpen(null); }}>שמור</button></div></div>}
    </Modal>
  </>;
}
