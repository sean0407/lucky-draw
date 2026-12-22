import { NextResponse, type NextRequest } from 'next/server';
import { isLocale, negotiate } from '@/lib/i18n';

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl, first = pathname.split('/')[1];
  if (!isLocale(first)) {
    const saved = req.cookies.get('locale')?.value ?? '', url = req.nextUrl.clone();
    url.pathname = `/${isLocale(saved) ? saved : negotiate(req.headers.get('accept-language'))}${pathname === '/' ? '' : pathname}`;
    return NextResponse.redirect(url);
  }
  const nonce = btoa(crypto.randomUUID()), dev = process.env.NODE_ENV !== 'production';
  const csp = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`, "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self'", `connect-src 'self'${dev ? ' ws:' : ''}`,
    "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ');
  const h = new Headers(req.headers);
  h.set('x-nonce', nonce); h.set('content-security-policy', csp);
  const res = NextResponse.next({ request: { headers: h } });
  res.headers.set('content-security-policy', csp);
  return res;
}
export const config = { matcher: ['/((?!api|_next|privacy$|.*\\..*).*)'] };
