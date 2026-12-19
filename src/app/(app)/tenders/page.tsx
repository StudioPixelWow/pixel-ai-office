import { rpc, me } from '@/lib/api';
import { Empty } from '@/components/ui';
import { Tenders } from './tenders';
export const dynamic = 'force-dynamic';
export default async function TendersPage() {
  const m = await me(); if (!['owner', 'admin', 'account_manager'].includes(m.role)) return <Empty>זמין לבעלים ולמנהלי לקוחות בלבד.</Empty>;
  const data = await rpc<any>('office_tenders').catch(() => null);
  return <Tenders rows={data?.rows ?? []} sources={data?.sources ?? null} lastScan={data?.last_scan ?? null} />;
}
