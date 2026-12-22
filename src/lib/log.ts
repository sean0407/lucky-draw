// 錯誤紀錄只留種類與位置。資料庫錯誤的訊息可能夾帶欄位內容（姓名、Email），所以不寫
export function logErr(where: string, e: any) {
  const pg = typeof e?.severity === 'string' || e?.name === 'PostgresError', at = String(e?.stack ?? '').split('\n').filter(l => /^\s+at /.test(l)).slice(0, 4).map(l => l.trim()).join(' | ');
  console.error(where, e?.name ?? 'Error', e?.code ?? '', pg ? (e?.constraint_name ?? e?.constraint ?? '') : String(e?.message ?? '').slice(0, 200), at);
}
