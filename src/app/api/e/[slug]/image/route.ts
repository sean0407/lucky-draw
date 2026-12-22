import { route } from '@/lib/api';
import { ApiError } from '@/lib/http';
import { entryImage } from '@/lib/signups';
export const GET = (_: Request, { params }: { params: Promise<{ slug: string }> }) => route(async () => {
  const b = await entryImage((await params).slug);
  if (!b) throw new ApiError(404, 'notFound');
  return new Response(new Uint8Array(b), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=300, s-maxage=300', 'Content-Security-Policy': "default-src 'none'" } });
});
