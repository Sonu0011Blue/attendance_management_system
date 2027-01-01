import { afterEach, describe, expect, it, vi } from 'vitest';
import { studentsApi, timetableApi } from '../lib/api';

/** Serves `total` rows the way the backend does: at most 200 per page, oldest first. */
function serve(total: number, failingPage?: number) {
  const requested: number[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const query = new URL(url, 'http://localhost').searchParams;
    const page = Number(query.get('page') || 1);
    const size = Math.min(200, Number(query.get('page_size') || 50));
    requested.push(page);
    const ids = Array.from({ length: total }, (_, i) => ({ id: i + 1 })).slice((page - 1) * size, page * size);
    const body = page === failingPage
      ? { success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'boom' } }
      : { success: true, count: total, total_pages: Math.max(1, Math.ceil(total / size)), results: ids };
    return new Response(JSON.stringify(body), { status: page === failingPage ? 500 : 200, headers: { 'Content-Type': 'application/json' } });
  }));
  return requested;
}

describe('list endpoints follow every page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('includes the newest session when a lecturer has several pages of them', async () => {
    serve(450);
    const res = await timetableApi.getSessions();
    expect(res.data?.results.map((s) => s.id)).toEqual(Array.from({ length: 450 }, (_, i) => i + 1));
  });

  it('bounds very long session lists but always keeps the most recent rows', async () => {
    const requested = serve(10_000);
    const res = await timetableApi.getSessions();
    expect(requested).toHaveLength(11);
    expect(res.data?.results.slice(-1)[0].id).toBe(10_000);
  });

  it('reports a failed page instead of returning a partial student list', async () => {
    serve(600, 3);
    const res = await studentsApi.getAllStudents();
    expect(res.ok).toBe(false);
  });
});
