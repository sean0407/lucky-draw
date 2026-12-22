import type { Metadata } from 'next';
import { VerifyLogin } from '@/components/Login';
export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' };
export default function Page() { return <VerifyLogin />; }
