import { route } from '@/lib/api';
import { ApiError, body, json, limitKey, rateLimit } from '@/lib/http';
import { signUp } from '@/lib/signups';
import { useProof } from '@/lib/proof';
import { cleanSource } from '@/lib/stats';
import { cleanSignup } from '@/lib/validate';

export const POST = (req: Request, { params }: { params: Promise<{ slug: string }> }) => route(async () => {
  const b = await body(req, 20_000), { slug } = await params;
  // 活動現場常有上百人共用一個網路，所以單一來源的額度按活動分開、放寬到每分鐘 150 次；整個活動另有總量上限
  await rateLimit(req, `signup-${slug}`, 150);
  await rateLimit(req, 'signup-hour', 3000, 3600);
  await limitKey('signup-all', slug, 1200);
  // 真人看不到的欄位被填了，多半是機器人
  if (b?.website) throw new ApiError(400, 'invalid');
  const s = cleanSignup(b);
  await useProof(slug, b.challenge, b.nonce);
  return json(await signUp(slug, s, cleanSource(b.via)), 201);
});
