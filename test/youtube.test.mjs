import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVideoId, fetchComments } from '../lib/youtube.js';
import { sameSiteOk } from '../lib/http.js';

test('parseVideoId 認得各種網址', () => {
  const id = 'dQw4w9WgXcQ';
  for (const u of [id, `https://www.youtube.com/watch?v=${id}&t=10`, `https://youtu.be/${id}?si=x`, `youtube.com/shorts/${id}`, `https://m.youtube.com/live/${id}`, `https://www.youtube.com/embed/${id}`])
    assert.equal(parseVideoId(u), id, u);
  for (const u of ['', 'abc', 'https://evil.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=short', null])
    assert.equal(parseVideoId(u), null, String(u));
});

const page = (items, next) => ({ ok: true, status: 200, json: async () => ({ items, nextPageToken: next }) });
const item = n => ({ snippet: { topLevelComment: { snippet: { authorDisplayName: 'u' + n, authorChannelId: { value: 'c' + n }, textOriginal: 't' + n, publishedAt: '2026-12-01T00:00:00Z' } } } });

test('fetchComments 會跟著分頁抓完', async () => {
  const urls = [];
  const f = async u => { urls.push(u); return urls.length === 1 ? page([item(1)], 'P2') : page([item(2)]); };
  const r = await fetchComments('dQw4w9WgXcQ', 'K', { fetchImpl: f });
  assert.deepEqual(r.comments.map(c => c.name), ['u1', 'u2']);
  assert.equal(r.comments[0].id, 'c1');
  assert.equal(r.truncated, false);
  assert.match(urls[1], /pageToken=P2/);
});

test('fetchComments 超過頁數上限會停並標記', async () => {
  let n = 0;
  const r = await fetchComments('dQw4w9WgXcQ', 'K', { fetchImpl: async () => page([item(++n)], 'more'), maxPages: 3 });
  assert.equal(r.comments.length, 3);
  assert.equal(r.truncated, true);
});

test('fetchComments 錯誤訊息轉成中文', async () => {
  const f = async () => ({ ok: false, status: 403, json: async () => ({ error: { errors: [{ reason: 'commentsDisabled' }] } }) });
  await assert.rejects(fetchComments('dQw4w9WgXcQ', 'K', { fetchImpl: f }), { message: '這支影片關閉了留言', status: 403 });
});

test('sameSiteOk 只放行同網域或白名單', () => {
  const req = h => ({ headers: { host: 'draw.example.com', ...h } });
  assert.equal(sameSiteOk(req({ origin: 'https://draw.example.com' }), ''), true);
  assert.equal(sameSiteOk(req({ referer: 'https://draw.example.com/' }), ''), true);
  assert.equal(sameSiteOk(req({ origin: 'https://evil.com' }), ''), false);
  assert.equal(sameSiteOk(req({}), ''), false);
  assert.equal(sameSiteOk(req({ origin: 'http://localhost:5173' }), 'http://localhost:5173'), true);
});

test('quotaExceeded 回 429', async () => {
  const f = async () => ({ ok: false, status: 403, json: async () => ({ error: { errors: [{ reason: 'quotaExceeded' }] } }) });
  await assert.rejects(fetchComments('dQw4w9WgXcQ', 'K', { fetchImpl: f }), { status: 429 });
});

test('限流：同一 IP 一分鐘第 6 次被擋', async () => {
  const { limited } = await import('../api/youtube.js');
  const ip = 'test-' + Math.random();
  const t = 1_000_000;
  for (let i = 0; i < 5; i++) assert.equal(limited(ip, t + i), false);
  assert.equal(limited(ip, t + 10), true);
  assert.equal(limited(ip, t + 61_000), false);
});

test('dev 伺服器擋路徑穿越', async () => {
  const { safePath } = await import('../scripts/dev.mjs');
  assert.ok(safePath('/index.html'));
  assert.equal(safePath('/../package.json'), null);
  assert.equal(safePath('/../public2/x'), null);
  assert.equal(safePath('/../.env.local'), null);
});

test('fetchComments 時間快用完時停下並標記 truncated', async () => {
  let t = 0, n = 0;
  const r = await fetchComments('dQw4w9WgXcQ', 'K', { fetchImpl: async () => { t += 20000; return page([item(++n)], 'more'); }, now: () => t, deadlineMs: 45000 });
  assert.equal(r.truncated, true);
  assert.ok(r.comments.length >= 1 && r.comments.length < 5);
});
