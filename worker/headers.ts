// 訪客自己送的來源位址一律不採用，只用 Cloudflare 給的。TEST_IP 只給本機 E2E，正式環境誤設也無效
export function trusted(req: Request, env: { DEPLOYED?: string; TEST_IP?: string }): Headers {
  const h = new Headers(req.headers), ip = req.headers.get('cf-connecting-ip');
  if (env.DEPLOYED || env.TEST_IP !== '1') { h.delete('x-real-ip'); if (ip) h.set('x-real-ip', ip); }
  for (const k of ['x-forwarded-for', 'x-forwarded-host']) h.delete(k);
  return h;
}
