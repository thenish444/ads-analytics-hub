import { getReport } from '@/lib/report';
import { withUser } from '@/lib/hosted';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const GET = withUser(async function GET(request: Request) {
  const url = new URL(request.url);
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  if (!ISO.test(from) || !ISO.test(to) || from > to) return Response.json({ error: 'Use from and to as YYYY-MM-DD.' }, { status: 400 });
  const days = (new Date(to).getTime() - new Date(from).getTime()) / 86400000;
  if (days > 366) return Response.json({ error: 'Pick a range of a year or less.' }, { status: 400 });
  const data = await getReport(from, to, url.searchParams.get('refresh') === '1');
  return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
});
