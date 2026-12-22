// 分享圖與網站地圖用的完整網址。沒設或設錯時不讓頁面壞掉
export function siteUrl(): string { try { return new URL(process.env.APP_URL!).origin; } catch { return 'http://localhost:5173'; } }
