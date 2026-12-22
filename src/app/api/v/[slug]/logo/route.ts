import { route } from '@/lib/api';
import { logoOf } from '@/lib/brand';
import { ApiError } from '@/lib/http';
export const GET = (_: Request, { params }: { params: Promise<{ slug: string }> }) => route(async () => {
  const b = await logoOf((await params).slug);
  if (!b) throw new ApiError(404, 'notFound');
  return new Response(new Uint8Array(b), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300, s-maxage=300', 'Content-Security-Policy': "default-src 'none'" } });
});
