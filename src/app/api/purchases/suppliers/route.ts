import { NextResponse } from 'next/server';
import { createSupplier } from '@/lib/db-service';

export async function POST(request: Request) {
  try {
    const fields = await request.json();
    return NextResponse.json(await createSupplier(fields), { status: 201 });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : 'Supplier could not be saved.',
    }, { status: 400 });
  }
}
