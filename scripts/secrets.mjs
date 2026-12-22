// 解讀 wrangler secret list 的結果。只看標準輸出：警告會寫在標準錯誤，混在一起會解析失敗。
// 只有確定這個 Worker 還不存在才當成空清單；其他失敗回傳 null，呼叫端要停下來，否則會把正式密鑰換掉
export function secretNames({ status, stdout, stderr }) {
  if (status !== 0) return /code: 10007|does not exist/i.test(stdout + stderr) ? [] : null;
  try { const x = JSON.parse(stdout.slice(stdout.indexOf('['))); return x.every(y => typeof y.name === 'string') ? x.map(y => y.name) : null; } catch { return null; }
}
