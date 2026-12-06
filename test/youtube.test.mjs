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
