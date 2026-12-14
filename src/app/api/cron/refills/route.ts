import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { ensureDbReady } from '@/lib/db-service';
import { scanChronicRefills } from '@/lib/refills';
import { pharmacyDb, platformDb, platformEnabled } from '@/lib/platform-db';

export const dynamic = 'force-dynamic';

function verifyCronAuth(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 24) return false;

  const supplied = request.headers.get('authorization') ||
    `Bearer ${request.headers.get('x-cron-secret') || ''}`;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(supplied), digest(`Bearer ${secret}`));
}

export async function GET(request: NextRequest) {
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!verifyCronAuth(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers });
  }

  try {
    const days = Number(request.nextUrl.searchParams.get('days') || 3);
    const asOfDate = request.nextUrl.searchParams.get('as_of') || undefined;
    const validDate = !asOfDate || /^\d{4}-\d{2}-\d{2}$/.test(asOfDate) && !Number.isNaN(Date.parse(asOfDate));
    if (!Number.isInteger(days) || days < 0 || days > 30 || !validDate) {
      return NextResponse.json({ success: false, error: 'Invalid refill scan date or threshold.' }, { status: 400, headers });
    }
    const db = platformEnabled() ? await selectPharmacy(request.nextUrl.searchParams.get('workspace')) : await ensureDbReady();
    if (!db) return NextResponse.json({ success: false, error: 'Specify an active workspace.' }, { status: 400, headers });
    const result = await scanChronicRefills({ db, daysThreshold: days, asOfDate });
    return NextResponse.json(result, { headers });
  } catch (error) {
    console.error('Refill scan failed', error);
    return NextResponse.json({ success: false, error: 'Refill scan failed.' }, { status: 500, headers });
  }
}

async function selectPharmacy(workspace: string | null) {
  if (!workspace) return null;
  const result = await (await platformDb()).execute({
    sql: "SELECT id FROM pharmacies WHERE code = ? AND status = 'active'", args: [workspace],
  });
  return typeof result.rows[0]?.id === 'string' ? pharmacyDb(result.rows[0].id) : null;
}

export const POST = GET;
