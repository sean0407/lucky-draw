import { authed } from '@/lib/api';
import { saveColor } from '@/lib/brand';
import { body, json, limitKey } from '@/lib/http';
export const PUT = (req: Request) => authed(req, async ws => { const b = await body(req, 500); await limitKey('brand', ws, 60); return json(await saveColor(ws, b?.color ?? null)); });
