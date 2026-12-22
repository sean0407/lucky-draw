import type { NextConfig } from 'next';
export default {
  poweredByHeader: false,
  devIndicators: false,
  async redirects() { return [{ source: '/privacy', destination: '/zh-TW/privacy', permanent: false }]; },
  async headers() {
    return [{ source: '/(.*)', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ] }];
  },
} satisfies NextConfig;
