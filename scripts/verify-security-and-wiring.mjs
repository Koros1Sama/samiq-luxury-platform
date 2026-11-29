/**
 * SAMIQ Security & Cross-Layer Contract Verification Harness
 * Tests P0/P1/P2 fixes against a live production Next.js server without polluting data/samiq-db.json.
 */

import fs from 'fs';
import path from 'path';
import assert from 'assert';
import { execSync, spawn } from 'child_process';

const PORT = 3098;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_PATH = path.resolve(process.cwd(), 'data', 'samiq-db.json');

async function waitReady(max = 35) {
  for (let i = 0; i < max; i++) {
    try {
      const r = await fetch(`${BASE}/api/store/features`);
      if (r.ok) return true;
    } catch {}
    await new Promise((res) => setTimeout(res, 1000));
  }
  return false;
}

async function main() {
  const originalDb = fs.readFileSync(DB_PATH, 'utf-8');
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const server = spawn(npmBin, ['run', 'start', '--', '-p', String(PORT)], {
    cwd: process.cwd(),
    shell: process.platform === 'win32',
    detached: process.platform !== 'win32',
    stdio: 'ignore',
  });

  try {
    assert.ok(await waitReady(40), `Server failed to start on :${PORT}`);

    // 1. P0: Referer & samiq_admin_active auth bypass MUST be blocked
    const bypassRes = await fetch(`${BASE}/api/store/orders`, {
      headers: {
        Referer: `${BASE}/admin`,
        Origin: BASE,
        Cookie: 'samiq_admin_active=1',
      },
    });
    assert.strictEqual(bypassRes.status, 401, 'CRITICAL: Referer/samiq_admin_active bypass was not blocked!');

    // 2. P0: Weak passcode '1234' MUST be rejected
    const weakLogin = await fetch(`${BASE}/api/admin/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: '1234' }),
    });
    assert.strictEqual(weakLogin.status, 401, 'Weak passcode 1234 must be rejected');

    // 3. P0: Role separation (admin vs owner)
    const adminLogin = await fetch(`${BASE}/api/admin/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'miftah2026' }),
    });
    assert.strictEqual(adminLogin.status, 200);
    const adminCookie = (adminLogin.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(adminCookie.startsWith('samiq_admin_session=') && adminCookie.includes('.'), 'Expected HMAC signed cookie');

    // Admin CANNOT mutate /api/platform/config (requires owner)
    const adminPlatformAttempt = await fetch(`${BASE}/api/platform/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ themeId: 'ivory-journal' }),
    });
    assert.strictEqual(adminPlatformAttempt.status, 401, 'Store admin must not modify owner platform config');

    // Owner CAN mutate /api/platform/config
    const ownerLogin = await fetch(`${BASE}/api/admin/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'samiq2026' }),
    });
    assert.strictEqual(ownerLogin.status, 200);
    const ownerCookie = (ownerLogin.headers.get('set-cookie') || '').split(';')[0];
    const ownerPlatformAttempt = await fetch(`${BASE}/api/platform/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ themeId: 'luxury-noir' }),
    });
    assert.strictEqual(ownerPlatformAttempt.status, 200, 'Owner platform config save should succeed');

    // 4. P0: Public order tampering (fake price = 0 & status = confirmed) MUST be overridden by server
    const beforeProd = (await (await fetch(`${BASE}/api/store/products`)).json()).products.find(
      (p) => p.id === 'prod-1'
    );
    const tamperedOrderRes = await fetch(`${BASE}/api/store/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'مختبر الأمان',
        customerPhone: '967771234000',
        city: 'صنعاء',
        address: 'حدة',
        items: [{ productId: 'prod-1', title: 'Fake', quantity: 2, unitPrice: { YER: 0, SAR: 0, USD: 0 } }],
        subtotalYer: 0,
        shippingFeeYer: 0,
        discountYer: 0,
        totalYer: 0,
        currency: 'YER',
        status: 'confirmed',
        paymentMethod: 'cod',
      }),
    });
    const tamperedData = await tamperedOrderRes.json();
    assert.strictEqual(tamperedData.success, true);
    assert.strictEqual(tamperedData.order.status, 'pending', 'Public checkout must never force status=confirmed');
    assert.strictEqual(tamperedData.order.stockDeducted, false, 'Public checkout must not deduct stock immediately');
    assert.ok(
      tamperedData.order.subtotalYer >= (beforeProd.prices.YER || 1) * 2,
      `Server did not recompute authoritative price! Got ${tamperedData.order.subtotalYer}`
    );

    // Confirm + Cancel auto-restores stock
    const confirmRes = await fetch(`${BASE}/api/store/orders`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ id: tamperedData.order.id, status: 'confirmed' }),
    });
    assert.strictEqual((await confirmRes.json()).order.stockDeducted, true);

    const cancelRes = await fetch(`${BASE}/api/store/orders`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ id: tamperedData.order.id, status: 'cancelled' }),
    });
    assert.strictEqual((await cancelRes.json()).order.stockDeducted, false, 'Cancelling order must auto-restore stock');

    // 5. Privacy-safe order tracking endpoint (no phone/address exposed)
    const trackRes = await (
      await fetch(`${BASE}/api/store/orders?track=${encodeURIComponent(tamperedData.order.orderNumber)}`)
    ).json();
    assert.strictEqual(trackRes.success, true);
    assert.strictEqual(trackRes.tracking.orderNumber, tamperedData.order.orderNumber);
    assert.strictEqual(trackRes.tracking.customerPhone, undefined, 'Tracking API leaked phone PII');
    assert.strictEqual(trackRes.tracking.address, undefined, 'Tracking API leaked street address PII');

    // 6. P1: Customer IDOR blocked & scrypt registration + session cookie works
    const idorAttempt = await fetch(`${BASE}/api/store/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'redeem_points', customerId: 'cust-1', pointsToRedeem: 100 }),
    });
    assert.strictEqual(idorAttempt.status, 401, 'Unauthenticated customer IDOR must return 401');

    const regRes = await fetch(`${BASE}/api/store/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'register',
        fullName: 'سارة الفحص',
        phone: '967779998877',
        password: 'StrongPassword2026!',
      }),
    });
    assert.strictEqual(regRes.status, 200);
    const custCookie = (regRes.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(custCookie.startsWith('samiq_customer_session='), 'Expected customer HttpOnly session cookie');

    const selfProfileRes = await fetch(`${BASE}/api/store/customers`, {
      headers: { Cookie: custCookie },
    });
    assert.strictEqual(selfProfileRes.status, 200);
    const selfProfileData = await selfProfileRes.json();
    assert.strictEqual(selfProfileData.customer.phone, '967779998877');
    assert.strictEqual(selfProfileData.customer.passwordHash, undefined, 'passwordHash must never be returned');

    // 7. P1: Reviews must NOT mark random fake batch codes as verified purchase
    const fakeReviewRes = await (
      await fetch(`${BASE}/api/store/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: 'prod-1',
          customerName: 'فاحص',
          rating: 5,
          comment: 'تجربة ممتازة',
          batchCodeVerified: 'FAKE-RANDOM-99999',
        }),
      })
    ).json();
    assert.strictEqual(fakeReviewRes.success, true);
    assert.strictEqual(fakeReviewRes.review.isVerifiedPurchase, false, 'Fake batch code must not earn verified badge');

    // 8. P1: SSR product page OpenGraph + JSON-LD + 404 on invalid slug + SSR home HTML
    const prodHtml = await (await fetch(`${BASE}/product/prod-1`)).text();
    assert.ok(prodHtml.includes('og:title') && prodHtml.includes('application/ld+json'), 'Product page missing SSR OG/JSON-LD');
    const missingProdRes = await fetch(`${BASE}/product/nonexistent-product-xyz-404`);
    assert.strictEqual(missingProdRes.status, 404, 'Unknown product slug should return HTTP 404');

    const homeHtml = await (await fetch(`${BASE}/`)).text();
    assert.ok(homeHtml.includes('مفتاح الجمال'), 'Home page SSR HTML should include storefront content');

    // 9. P1: Evolution webhook syncs inbound WhatsApp message to Admin Inbox
    const evoRes = await (
      await fetch(`${BASE}/api/webhooks/evolution`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'messages.upsert',
          data: {
            key: { remoteJid: '967775551122@s.whatsapp.net' },
            pushName: 'أحمد الاختبار',
            message: { conversation: 'مرحباً هل السيروم متوفر؟' },
          },
        }),
      })
    ).json();
    assert.strictEqual(evoRes.syncedToInbox, true, 'Evolution webhook did not sync to inbox');

    // 10. Wave 1-3: Inbox customer_msg & Bookings ?phone= PII require auth
    const unauthInbox = await fetch(`${BASE}/api/store/inbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'customer_msg', conversationId: 'conv-1', text: 'spoof' }),
    });
    assert.strictEqual(unauthInbox.status, 401, 'Unauthenticated inbox customer_msg must return 401');

    const unauthBookings = await fetch(`${BASE}/api/store/bookings?phone=967775001122`);
    assert.strictEqual(unauthBookings.status, 401, 'Unauthenticated bookings ?phone= lookup must return 401');

    // 11. Wave 1-3: Float quantity rejected (400)
    const floatQtyRes = await fetch(`${BASE}/api/store/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'مختبر',
        customerPhone: '967771234001',
        items: [{ productId: 'prod-1', quantity: 1.5 }],
        currency: 'YER',
      }),
    });
    assert.strictEqual(floatQtyRes.status, 400, 'Non-integer item quantity must return 400');

    // 12. Wave 1-3: Unknown batch code fails closed (isVerified === false) & productId guide works
    const unknownBatchData = await (
      await fetch(`${BASE}/api/store/authenticity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchCode: 'ZZZ-UNKNOWN-9999' }),
      })
    ).json();
    assert.strictEqual(unknownBatchData.success, true);
    assert.strictEqual(unknownBatchData.verification?.isVerified, false, 'Unknown batch code must return isVerified: false');

    const guideData = await (
      await fetch(`${BASE}/api/store/authenticity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: 'prod-1' }),
      })
    ).json();
    assert.strictEqual(guideData.success, true);
    assert.ok(guideData.guide && guideData.guide.original, 'Authenticity POST { productId } must return guide');

    // 13. Wave 1-3: Private loyalty coupon hidden from public GET /api/store/coupons
    const redeemRes = await fetch(`${BASE}/api/store/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: custCookie },
      body: JSON.stringify({ action: 'redeem_points', customerId: selfProfileData.customer.id, pointsToRedeem: 100 }),
    });
    const redeemData = await redeemRes.json();
    assert.strictEqual(redeemData.success, true);
    assert.ok(redeemData.couponCode, 'Expected redeemed loyalty coupon code');
    const pubCoupons = await (await fetch(`${BASE}/api/store/coupons`)).json();
    assert.ok(
      !(pubCoupons.coupons || []).some((c) => c.code === redeemData.couponCode),
      'Private loyalty coupon leaked in public GET /api/store/coupons!'
    );

    // 14. Wave 3: Missing blog slug returns HTTP 404
    const missingBlogRes = await fetch(`${BASE}/blog/nonexistent-article-xyz-404`);
    assert.strictEqual(missingBlogRes.status, 404, 'Unknown blog slug should return HTTP 404');

    console.log('ALL SECURITY & CROSS-LAYER VERIFICATION CHECKS PASSED');
  } finally {
    try {
      if (process.platform === 'win32' && server.pid) {
        execSync(`taskkill /PID ${server.pid} /T /F`, { stdio: 'ignore' });
      } else if (server.pid) {
        try {
          process.kill(-server.pid, 'SIGKILL');
        } catch {
          server.kill('SIGKILL');
        }
      }
    } catch {}
    fs.writeFileSync(DB_PATH, originalDb, 'utf-8');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('SECURITY VERIFICATION FAILED:', err);
  process.exit(1);
});
