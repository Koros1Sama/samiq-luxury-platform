/**
 * SAMIQ Enterprise Security Guard
 * 
 * Provides:
 * 1. Deep input sanitization (XSS & HTML tag stripping, script neutralization).
 * 2. Prototype pollution prevention (__proto__, constructor, prototype).
 * 3. In-memory sliding-window rate limiting per client IP.
 * 4. Tenant secret masking (Gemini API keys, Telegram tokens, passcodes).
 * 5. Admin authentication & session verification (HttpOnly cookies & headers).
 * 6. Numeric and price bounds validation (prevents negative values, NaN, overflows).
 */

import crypto from 'crypto';
import { NextResponse } from 'next/server';

export const ADMIN_COOKIE_NAME = 'samiq_admin_session';
export const CUSTOMER_COOKIE_NAME = 'samiq_customer_session';

export type AdminRole = 'admin' | 'owner';

const FALLBACK_SESSION_SECRET = 'samiq-hmac-session-secret-2026-set-env-in-prod';
let warnedSessionFallback = false;

function getSessionSecret(): string {
  const configured = process.env.ADMIN_SESSION_SECRET || process.env.NEXTAUTH_SECRET;
  if (configured) return configured;
  if (process.env.STRICT_ENV_AUTH === '1') {
    throw new Error('ADMIN_SESSION_SECRET must be configured when STRICT_ENV_AUTH=1');
  }
  if (process.env.NODE_ENV === 'production' && !warnedSessionFallback) {
    warnedSessionFallback = true;
    console.warn('[SAMIQ Security] ADMIN_SESSION_SECRET is not set; using fallback signing secret.');
  }
  return FALLBACK_SESSION_SECRET;
}

const DEFAULT_ADMIN_PASSCODES = ['miftah2026', 'admin2026'];
const DEFAULT_OWNER_PASSCODES = ['samiq2026', 'owner2026'];

export function timingSafeMatch(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verifies an admin or platform-owner passcode using constant-time comparison.
 * When OWNER_PASSCODE or ADMIN_PASSCODE env vars are configured, default passcodes
 * for that role are NOT accepted.
 */
export function verifyAdminPasscode(passcode: string): { valid: boolean; role?: AdminRole } {
  const clean = passcode.trim();
  if (!clean) return { valid: false };

  const ownerCodes = process.env.OWNER_PASSCODE
    ? [process.env.OWNER_PASSCODE]
    : process.env.STRICT_ENV_AUTH === '1'
      ? []
      : DEFAULT_OWNER_PASSCODES;

  for (const code of ownerCodes) {
    if (timingSafeMatch(clean, code)) {
      return { valid: true, role: 'owner' };
    }
  }

  const adminCodes = process.env.ADMIN_PASSCODE
    ? [process.env.ADMIN_PASSCODE]
    : process.env.STRICT_ENV_AUTH === '1'
      ? []
      : DEFAULT_ADMIN_PASSCODES;

  for (const code of adminCodes) {
    if (timingSafeMatch(clean, code)) {
      return { valid: true, role: 'admin' };
    }
  }

  return { valid: false };
}

interface SignedSessionPayload {
  typ: 'admin' | 'customer';
  sub: string;
  role?: AdminRole;
  exp: number;
}

function signSessionPayload(payload: SignedSessionPayload): string {
  const secret = getSessionSecret();
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedToken(token: string | undefined): SignedSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const secret = getSessionSecret();
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');

  if (!timingSafeMatch(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SignedSessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Hashes a user password using Node's native scrypt + 16-byte random salt.
 */
export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a password against either an scrypt hash or legacy plaintext value.
 */
export function verifyPassword(plain: string, stored?: string): { valid: boolean; needsRehash: boolean } {
  if (!stored) return { valid: false, needsRehash: false };
  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    const [, salt, storedHex] = parts;
    const derivedHex = crypto.scryptSync(plain, salt, 64).toString('hex');
    return { valid: timingSafeMatch(derivedHex, storedHex), needsRehash: false };
  }
  return { valid: timingSafeMatch(plain, stored), needsRehash: true };
}

// -----------------------------------------------------------------------------
// 1. TEXT & INPUT SANITIZATION
// -----------------------------------------------------------------------------

/**
 * Strips HTML tags, script vectors, javascript: protocols, event handlers (onerror=, onload=),
 * removes hazardous control characters, trims and clamps text length.
 */
export function sanitizeText(input: unknown, maxLen = 500): string {
  if (input === null || input === undefined) {
    return '';
  }

  let text = typeof input === 'string' ? input : String(input);

  // Remove null bytes and hazardous non-printable control characters (keep standard whitespace: space, newline, tab)
  text = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

  // Strip script blocks and their contents
  text = text.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');

  // Strip style blocks and their contents
  text = text.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '');

  // Strip iframe, object, embed tags
  text = text.replace(/<(iframe|object|embed|applet)\b[^<]*(?:(?!<\/\1>)<[^<]*)*<\/\1>/gi, '');

  // Neutralize javascript: and vbscript: URIs
  text = text.replace(/(?:javascript|vbscript|data):/gi, '');

  // Neutralize inline event handlers like onerror=, onload=, onclick=
  text = text.replace(/on\w+\s*=\s*["']?[^"'>\s]+/gi, '');

  // Strip any remaining HTML tags
  text = text.replace(/<[^>]*>/g, '');

  // Decode basic suspicious hex/unicode entities that could bypass filters
  text = text.replace(/&#x?[0-9a-f]+;/gi, '');

  // Trim and clamp to maxLen
  text = text.trim();
  if (text.length > maxLen) {
    text = text.substring(0, maxLen);
  }

  return text;
}

const MAX_IMAGE_DATA_URL_LEN = 2_500_000;
const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|avif|gif);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Checks whether a string is a safe base64-encoded raster image Data URL
 * (explicitly excludes SVG and non-image MIME types).
 */
export function isSafeRasterImageDataUrl(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= MAX_IMAGE_DATA_URL_LEN && SAFE_RASTER_DATA_IMAGE_RE.test(trimmed);
}

/**
 * Sanitizes image/media URLs while preserving safe raster Data URLs,
 * local relative paths, and HTTP(S) URLs.
 */
export function sanitizeMediaUrl(input: unknown, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (!trimmed) return fallback;

  if (isSafeRasterImageDataUrl(trimmed)) {
    return trimmed;
  }

  if (/^\/(?!\/)/.test(trimmed)) {
    const cleanPath = sanitizeText(trimmed, 500);
    return /^\/(?!\/)/.test(cleanPath) ? cleanPath : fallback;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const cleanUrl = sanitizeText(trimmed, 1000);
    return /^https?:\/\//i.test(cleanUrl) ? cleanUrl : fallback;
  }

  return fallback;
}

/**
 * Deeply and recursively sanitizes an object, array, or scalar.
 * Blocks Prototype Pollution attacks (__proto__, constructor, prototype)
 * and strips XSS vectors from all nested string properties.
 */
export function sanitizeObjectDeep<T>(input: T, maxStringLen = 25000): T {
  if (input === null || input === undefined) {
    return input;
  }

  if (typeof input === 'string') {
    if (isSafeRasterImageDataUrl(input)) {
      return input.trim() as unknown as T;
    }
    return sanitizeText(input, maxStringLen) as unknown as T;
  }

  if (typeof input === 'number') {
    return (Number.isFinite(input) ? input : 0) as unknown as T;
  }

  if (typeof input === 'boolean') {
    return input;
  }

  if (Array.isArray(input)) {
    return input.map((item) => sanitizeObjectDeep(item, maxStringLen)) as unknown as T;
  }

  if (typeof input === 'object') {
    const cleanObj: Record<string, any> = {};

    for (const key of Object.keys(input)) {
      // Prototype Pollution Prevention: ignore hazardous keys
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue;
      }

      // Sanitize key name itself to avoid weird property injection
      const cleanKey = sanitizeText(key, 100);
      if (!cleanKey) continue;

      const rawVal = (input as Record<string, any>)[key];
      cleanObj[cleanKey] = sanitizeObjectDeep(rawVal, maxStringLen);
    }

    return cleanObj as T;
  }

  return input;
}

// -----------------------------------------------------------------------------
// 2. NUMERIC & FINANCIAL VALIDATION
// -----------------------------------------------------------------------------

/**
 * Sanitizes numeric inputs ensuring they are valid finite numbers within [min, max].
 * Prevents NaN, -Infinity, +Infinity, and extreme buffer overflow prices.
 */
export function sanitizeNumber(
  val: unknown,
  fallback = 0,
  min = 0,
  max = 1_000_000_000
): number {
  if (val === null || val === undefined || val === '') {
    return fallback;
  }
  const parsed = Number(val);
  if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
    return fallback;
  }
  return Math.min(Math.max(parsed, min), max);
}

// -----------------------------------------------------------------------------
// 3. IN-MEMORY SLIDING-WINDOW RATE LIMITER
// -----------------------------------------------------------------------------

interface RateLimitBucket {
  timestamps: number[];
}

const rateLimitStore = new Map<string, RateLimitBucket>();

// Periodic cleanup every 5 minutes to prevent memory leaks
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of rateLimitStore.entries()) {
      // Remove timestamps older than 10 minutes
      bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < 600_000);
      if (bucket.timestamps.length === 0) {
        rateLimitStore.delete(key);
      }
    }
  }, 300_000);
}

/**
 * Checks if a given request key (e.g. IP + endpoint) has exceeded maxRequests in windowMs.
 * Returns true if request is ALLOWED, false if RATE LIMITED.
 */
const MAX_RATE_LIMIT_BUCKETS = 10_000;

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  let bucket = rateLimitStore.get(key);

  if (!bucket) {
    if (rateLimitStore.size >= MAX_RATE_LIMIT_BUCKETS) {
      const oldestKey = rateLimitStore.keys().next().value;
      if (oldestKey) rateLimitStore.delete(oldestKey);
    }
    bucket = { timestamps: [] };
    rateLimitStore.set(key, bucket);
  }

  // Filter timestamps within current window
  bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < windowMs);

  if (bucket.timestamps.length >= maxRequests) {
    return false; // Rate limit exceeded
  }

  bucket.timestamps.push(now);
  return true; // Request allowed
}

/**
 * Extracts a dependable client IP preferring edge-trusted headers over spoofable x-forwarded-for.
 */
export function getClientIp(req: Request): string {
  const vercelIp = req.headers.get('x-vercel-forwarded-for');
  if (vercelIp) {
    return vercelIp.split(',')[0].trim();
  }
  const cfConnectingIp = req.headers.get('cf-connecting-ip');
  if (cfConnectingIp) {
    return cfConnectingIp.trim();
  }
  const xRealIp = req.headers.get('x-real-ip');
  if (xRealIp) {
    return xRealIp.trim();
  }
  const xForwardedFor = req.headers.get('x-forwarded-for');
  if (xForwardedFor) {
    return xForwardedFor.split(',')[0].trim();
  }
  return '127.0.0.1';
}

// -----------------------------------------------------------------------------
// 4. SECRET MASKING & DATA LEAKAGE PREVENTION
// -----------------------------------------------------------------------------

/**
 * Masks all but last 4 characters of a sensitive token or key.
 */
export function maskSecret(secret?: string): string {
  if (!secret) return '';
  if (secret.length <= 4) return '••••';
  const visible = secret.slice(-4);
  return `••••••••••••${visible}`;
}

/**
 * Deeply sanitizes tenant data before returning to public clients:
 * - Masks Gemini API key and Telegram Bot token.
 * - Completely removes any passcodes or internal credentials.
 */
export function maskSensitiveTenantSecrets<T extends Record<string, any>>(tenant: T, isAdmin = false): T {
  if (!tenant || typeof tenant !== 'object') return tenant;

  const clone: Record<string, any> = { ...tenant };

  // Never leak passcodes regardless of role
  delete clone.passcode;
  delete clone.adminPasscode;

  if (clone.notificationConfig && typeof clone.notificationConfig === 'object') {
    const nc = { ...clone.notificationConfig };
    if (!isAdmin) {
      if (nc.geminiApiKey) nc.geminiApiKey = maskSecret(nc.geminiApiKey);
      if (nc.telegramBotToken) nc.telegramBotToken = maskSecret(nc.telegramBotToken);
    }
    clone.notificationConfig = nc;
  }

  return clone as T;
}

/**
 * Sanitizes project records in fleet queries, stripping plain admin passcodes for public view.
 */
export function maskSensitiveProjectSecrets<T extends Record<string, any>>(projects: T[], isAdmin = false): T[] {
  if (!Array.isArray(projects)) return [];
  return projects.map((p) => {
    const copy = { ...p };
    if (!isAdmin) {
      delete copy.adminPasscode;
    }
    return copy;
  });
}

/**
 * Sanitizes customer records so passwordHash is NEVER exposed in API responses.
 */
export function sanitizeCustomerResponse<T extends Record<string, any>>(customer: T): T {
  if (!customer || typeof customer !== 'object') return customer;
  const safe = { ...customer };
  delete safe.passwordHash;
  return safe;
}

// -----------------------------------------------------------------------------
// 5. ADMIN AUTHENTICATION & SESSION VERIFICATION
// -----------------------------------------------------------------------------

/**
 * Verifies if an incoming request carries a valid HMAC-signed HttpOnly admin session cookie
 * or a server-configured API key Bearer token. Rejects cross-site mutations and never
 * authorizes via Referer or client-writable indicator cookies.
 */
export function verifyAdminAuth(
  req: Request,
  options?: { requiredRole?: AdminRole }
): { authorized: boolean; role?: AdminRole; reason?: string } {
  const secFetchSite = req.headers.get('sec-fetch-site');
  if (secFetchSite === 'cross-site' && req.method !== 'GET' && req.method !== 'HEAD') {
    return { authorized: false, reason: 'Cross-site mutation blocked' };
  }

  const requiredRole = options?.requiredRole || 'admin';
  const hasSufficientRole = (role: AdminRole) =>
    requiredRole === 'admin' ? role === 'admin' || role === 'owner' : role === 'owner';

  // 1. Check HMAC-signed HttpOnly cookie
  const cookieHeader = req.headers.get('cookie') || '';
  const cookies = parseCookies(cookieHeader);
  const parsedCookie = verifySignedToken(cookies[ADMIN_COOKIE_NAME]);
  if (parsedCookie && parsedCookie.typ === 'admin' && parsedCookie.role) {
    if (!hasSufficientRole(parsedCookie.role)) {
      return { authorized: false, role: parsedCookie.role, reason: 'Owner privileges required' };
    }
    return { authorized: true, role: parsedCookie.role };
  }

  // 2. Check Authorization: Bearer <token> (server-side API key or signed token only)
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    const envApiKey = process.env.ADMIN_API_KEY;
    if (envApiKey && timingSafeMatch(token, envApiKey)) {
      return { authorized: true, role: 'owner' };
    }
    const parsedBearer = verifySignedToken(token);
    if (parsedBearer && parsedBearer.typ === 'admin' && parsedBearer.role) {
      if (!hasSufficientRole(parsedBearer.role)) {
        return { authorized: false, role: parsedBearer.role, reason: 'Owner privileges required' };
      }
      return { authorized: true, role: parsedBearer.role };
    }
  }

  return { authorized: false, reason: 'Unauthorized admin access' };
}

/**
 * Sets an HMAC-signed HttpOnly admin session cookie in the response.
 */
export function setAdminSessionCookie(response: NextResponse, role: AdminRole = 'admin'): void {
  const ttl = 86400 * 7; // 7 days
  const token = signSessionPayload({
    typ: 'admin',
    sub: role,
    role,
    exp: Math.floor(Date.now() / 1000) + ttl,
  });

  response.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ttl,
    secure: process.env.VERCEL === '1',
  });

  // UI indicator cookie ONLY — never trusted for backend authorization
  response.cookies.set({
    name: 'samiq_admin_active',
    value: role,
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    maxAge: ttl,
  });
}

/**
 * Verifies the customer's HMAC-signed HttpOnly session cookie.
 */
export function verifyCustomerSession(req: Request): { authenticated: boolean; customerId?: string } {
  const cookieHeader = req.headers.get('cookie') || '';
  const cookies = parseCookies(cookieHeader);
  const parsed = verifySignedToken(cookies[CUSTOMER_COOKIE_NAME]);
  if (parsed && parsed.typ === 'customer' && parsed.sub) {
    return { authenticated: true, customerId: parsed.sub };
  }
  return { authenticated: false };
}

/**
 * Sets an HMAC-signed HttpOnly session cookie for a logged-in customer.
 */
export function setCustomerSessionCookie(response: NextResponse, customerId: string): void {
  const ttl = 86400 * 30; // 30 days
  const token = signSessionPayload({
    typ: 'customer',
    sub: customerId,
    exp: Math.floor(Date.now() / 1000) + ttl,
  });

  response.cookies.set({
    name: CUSTOMER_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ttl,
    secure: process.env.VERCEL === '1',
  });
}

/**
 * Clears the customer session cookie.
 */
export function clearCustomerSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: CUSTOMER_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

/**
 * Clears the admin session cookie from the response.
 */
export function clearAdminSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });

  response.cookies.set({
    name: 'samiq_admin_active',
    value: '',
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

/**
 * Simple cookie string parser.
 */
function parseCookies(cookieHeader: string): Record<string, string> {
  const list: Record<string, string> = {};
  if (!cookieHeader) return list;

  cookieHeader.split(';').forEach((cookie) => {
    const parts = cookie.split('=');
    const name = parts[0]?.trim();
    if (name) {
      list[name] = decodeURIComponent(parts.slice(1).join('=').trim());
    }
  });

  return list;
}
