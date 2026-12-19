import { adminSql } from '@/lib/db/client';
import type { Sql } from 'postgres';

export type DemoLockRefusal = 'not_found' | 'not_demo' | 'not_agency';

/**
 * Runs `work` in one owner-pool transaction, but only after re-checking under a
 * row lock that the tenant is a demo workspace and that the caller is agency
 * staff. This is the ONE place the demo reset may reach the owner pool: the
 * caller keeps its logic and its error mapping, so API status codes do not
 * change, while the privileged access stays in a reviewed boundary.
 */
export async function withDemoWorkspaceLock<T>(options: {
  userId: string;
  tenantId: string;
  refuse: (reason: DemoLockRefusal) => Error;
  work: (tx: Sql) => Promise<T>;
}): Promise<T> {
  return adminSql.begin(async (tx) => {
    const [tenant] = await tx`
      select workspace_type from public.tenants where id = ${options.tenantId}::uuid for update
    `;
    if (!tenant) throw options.refuse('not_found');
    if (tenant.workspace_type !== 'demo') throw options.refuse('not_demo');
    const [agency] = await tx`
      select 1 from public.agency_members where user_id = ${options.userId}::uuid limit 1
    `;
    if (!agency) throw options.refuse('not_agency');
    return options.work(tx as unknown as Sql);
  });
}
