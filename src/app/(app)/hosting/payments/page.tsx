import { rpc, me } from '@/lib/api';
import { Empty } from '@/components/ui';
import { Payments } from './payments';
export const dynamic = 'force-dynamic';
export default async function HostingPaymentsPage() {
  const m = await me(); if (!['owner', 'admin', 'account_manager'].includes(m.role)) return <Empty>זמין לבעלים ולמנהלי לקוחות בלבד.</Empty>;
  const rows = await rpc<any[]>('office_hosted_sites').catch(() => []);
  return <Payments rows={rows.filter((s) => s.kind === 'client' && s.payment_status && s.payment_status !== 'none')} />;
}
