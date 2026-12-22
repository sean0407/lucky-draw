import 'server-only';
import { appendFile } from 'node:fs/promises';
import nodemailer from 'nodemailer';

// 本機與測試寫進檔案，不會真的寄出；正式環境用 SMTP。
const file = () => (process.env.VERCEL ? undefined : process.env.MAIL_FILE);
export const mailEnabled = () => Boolean(file() || (process.env.SMTP_URL && process.env.MAIL_FROM));
export async function sendMail(to: string, subject: string, text: string) {
  const f = file();
  if (f) return appendFile(f, JSON.stringify({ to, subject, text }) + '\n');
  if (!process.env.SMTP_URL || !process.env.MAIL_FROM) throw new Error('mail disabled');
  await nodemailer.createTransport(process.env.SMTP_URL).sendMail({ from: process.env.MAIL_FROM, to, subject, text });
}
