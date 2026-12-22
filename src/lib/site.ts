// 分享圖與網站地圖用的完整網址。APP_URL 沒設時退回 Vercel 的正式網址，不讓頁面壞掉
export function siteUrl(): string {
  for (const u of [process.env.APP_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]) try { if (u) return new URL(u).origin; } catch {}
  return 'http://localhost:5173';
}
