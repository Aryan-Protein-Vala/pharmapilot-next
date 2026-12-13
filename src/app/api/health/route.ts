import { ensureDbReady } from '@/lib/db-service';

import { accessRequired, ownerConfig } from '@/lib/access';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    if (accessRequired() && !ownerConfig()) return Response.json({ status: 'setup-required' }, { status: 503 });
    const db = await ensureDbReady();
    await db.execute('SELECT id FROM shop_profile LIMIT 1');
    return Response.json({ status: 'ready' });
  } catch (error) {
    console.error('ERP database readiness check failed', error);
    return Response.json({ status: 'unavailable' }, { status: 503 });
  }
}
