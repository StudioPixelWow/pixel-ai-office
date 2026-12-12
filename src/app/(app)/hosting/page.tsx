import { rpc, me } from '@/lib/api';
import { Empty } from '@/components/ui';
import { Hosting } from './hosting';
export const dynamic = 'force-dynamic';
export default async function HostingPage() {
  const m = await me(); if (!['owner', 'admin', 'account_manager'].includes(m.role)) return <Empty>זמין לבעלים ולמנהלי לקוחות בלבד.</Empty>;
  const [rows, clients] = await Promise.all([
    rpc<any[]>('office_hosted_sites').catch(() => []),
    rpc<any[]>('office_list', { p_entity: 'clients', p_filters: {}, p_limit: 500, p_offset: 0 }).catch(() => []),
  ]);
  return <Hosting rows={rows} clients={clients.filter((c: any) => !c.archived_at).map((c: any) => ({ id: c.id, name: c.name }))} />;
}
