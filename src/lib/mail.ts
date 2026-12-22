import 'server-only';
import nodemailer from 'nodemailer';

// 本機與測試交給 scripts/dev.mjs 寫進檔案，不會真的寄出；正式環境用 SMTP。
const sink = () => (process.env.DEPLOYED ? undefined : /^http:\/\/localhost:\d+$/.exec(process.env.MAIL_SINK ?? '')?.[0]);
export const mailEnabled = () => Boolean(sink() || (process.env.SMTP_URL && process.env.MAIL_FROM));
export async function sendMail(to: string, subject: string, text: string) {
  const s = sink();
  if (s) { if (!(await fetch(s, { method: 'POST', body: JSON.stringify({ to, subject, text }) })).ok) throw new Error('mail sink'); return; }
  if (!process.env.SMTP_URL || !process.env.MAIL_FROM) throw new Error('mail disabled');
  await nodemailer.createTransport(process.env.SMTP_URL).sendMail({ from: process.env.MAIL_FROM, to, subject, text });
}
