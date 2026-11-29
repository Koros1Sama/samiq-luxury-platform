import { NextResponse } from 'next/server';
import { getAllBranches, getAllCategories, getDb, hydrateDbFromSupabase } from '@/core/db/store';

export async function GET() {
  try {
    await hydrateDbFromSupabase();
    const db = getDb();
    const safeTenant = db.tenant
      ? {
          ...db.tenant,
          notificationConfig: undefined,
        }
      : undefined;
    return NextResponse.json({
      success: true,
      features: db.features,
      currency: db.tenant?.currency || 'YER',
      tenant: safeTenant,
      branches: getAllBranches(),
      categories: getAllCategories(),
      shippingZones: db.shippingZones || [],
    });
  } catch {
    return NextResponse.json({ success: false, features: {} }, { status: 500 });
  }
}
