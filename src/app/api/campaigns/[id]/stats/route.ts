import { authed } from '@/lib/api';
import { json } from '@/lib/http';
import { statsOf } from '@/lib/stats';
export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => authed(req, async ws => json(await statsOf((await params).id, ws)));
