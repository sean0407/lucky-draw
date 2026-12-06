// 從平台匯入留言：Facebook 粉專、Instagram 專業帳號（經 Facebook 登入）、YouTube（伺服器端 API）。
// 權杖只放在這個分頁的記憶體，不存瀏覽器、不送到我們的伺服器。
{
  const box = document.getElementById('imp');
  const S = { cfg: null, sdk: null, token: '', user: '', pages: [], page: '', posts: [], post: '', loading: '', replies: false };
  const FB_SCOPES = 'pages_show_list,pages_read_engagement,pages_read_user_content,business_management';
  const IG_SCOPES = FB_SCOPES + ',instagram_basic,instagram_manage_comments';
  const MAX_PAGES = 100;

  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'on') for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
      else if (v === true) n.setAttribute(k, '');
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null) n.append(c);
    return n;
  };
  const note = t => el('p', { class: 'meta' }, t);
  const fail = e => { S.loading = ''; window.LH.toast(e.message || String(e)); render(); };

  async function config() {
    if (S.cfg) return S.cfg;
    try { const r = await fetch('/api/config'); S.cfg = r.ok ? await r.json() : {}; } catch { S.cfg = {}; }
    return S.cfg;
  }

  // ---------- Facebook SDK 與 Graph API ----------
  function loadSdk(appId, version) {
    if (S.sdk) return S.sdk;
    S.sdk = new Promise((ok, no) => {
      window.fbAsyncInit = () => { FB.init({ appId, version, cookie: false, xfbml: false }); ok(window.FB); };
      const s = document.createElement('script');
      s.src = 'https://connect.facebook.net/zh_TW/sdk.js'; s.async = true; s.crossOrigin = 'anonymous';
      s.onerror = () => { S.sdk = null; no(new Error('Facebook 登入元件載入失敗，請檢查網路或擋廣告外掛')); };
      document.head.append(s);
    });
    return S.sdk;
  }
  async function graph(path, params, token) {
    const v = S.cfg.graphVersion;
    const url = path.startsWith('https://') ? path : `https://graph.facebook.com/${v}/${path}?${new URLSearchParams({ ...params, access_token: token })}`;
    const r = await fetch(url);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error('Facebook：' + (j.error?.message || `HTTP ${r.status}`));
    return j;
  }
  async function all(path, params, token) {
    const out = []; let j = await graph(path, params, token), n = 1, truncated = false;
    out.push(...(j.data || []));
    while (j.paging?.next) {
      if (n >= MAX_PAGES) { truncated = true; break; }
      j = await graph(j.paging.next); n++;
      out.push(...(j.data || []));
    }
    return { data: out, truncated };
  }
  async function login(plat) {
    const FB = await loadSdk(S.cfg.fbAppId, S.cfg.graphVersion);
    const resp = await new Promise(r => FB.login(r, { scope: plat === 'ig' ? IG_SCOPES : FB_SCOPES, auth_type: 'rerequest', return_scopes: true }));
    if (!resp.authResponse) throw new Error('沒有完成 Facebook 登入');
    S.token = resp.authResponse.accessToken;
    const me = await graph('me', { fields: 'name' }, S.token);
    S.user = me.name || '';
    const { data } = await all('me/accounts', { fields: 'id,name,access_token,instagram_business_account{id,username}', limit: '100' }, S.token);
    S.pages = data; S.page = ''; S.posts = []; S.post = '';
    if (!data.length) throw new Error('這個帳號沒有可管理的粉專，或登入時沒有勾選粉專');
  }
  function logout() {
    try { window.FB?.logout(() => {}); } catch {}
    Object.assign(S, { token: '', user: '', pages: [], page: '', posts: [], post: '' });
    render();
  }
  const curPage = () => S.pages.find(p => p.id === S.page);

  async function loadPosts(plat) {
    const p = curPage(); S.posts = []; S.post = '';
    if (!p) return;
    if (plat === 'ig') {
      const ig = p.instagram_business_account;
      const { data } = await graph(`${ig.id}/media`, { fields: 'id,caption,timestamp,comments_count', limit: '50' }, p.access_token);
      S.posts = data.map(m => ({ id: m.id, label: label(m.timestamp, m.caption, m.comments_count) }));
    } else {
      const { data } = await graph(`${p.id}/posts`, { fields: 'id,message,created_time,comments.summary(true).limit(0)', limit: '50' }, p.access_token);
      S.posts = data.map(m => ({ id: m.id, label: label(m.created_time, m.message, m.comments?.summary?.total_count) }));
    }
  }
  function label(time, text, count) {
    const d = new Date(time);
    const t = isNaN(d) ? '' : `${d.getMonth() + 1}/${d.getDate()} `;
    const s = [...String(text || '（沒有文字）').replace(/\s+/g, ' ')].slice(0, 28).join('');
    return `${t}${s}${count != null ? `（${count} 則留言）` : ''}`;
  }

  // 只給頁面自己的解析器讀，不加試算表公式防護（那個在「複製為 CSV」才做）
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const toCsv = rows => '名稱,留言,時間,帳號ID,標記\n' + rows.map(r => [r.name, r.text, r.time, r.id, (r.tags || []).join('|')].map(q).join(',')).join('\n');

  async function grab(plat) {
    const p = curPage();
    let rows = [], truncated = false, missing = 0, host = '';
    if (plat === 'ig') {
      const fields = 'id,text,timestamp,username,from{id,username}' + (S.replies ? ',replies.limit(50){id,text,timestamp,username,from{id,username}}' : '');
      const r = await all(`${S.post}/comments`, { fields, limit: '50' }, p.access_token);
      truncated = r.truncated; host = p.instagram_business_account.username || '';
      const push = c => rows.push({ name: c.username || c.from?.username || '', id: c.from?.id || '', text: c.text || '', time: c.timestamp || '' });
      for (const c of r.data) { push(c); for (const x of c.replies?.data || []) push(x); }
    } else {
      const r = await all(`${S.post}/comments`, { fields: 'id,from{id,name},message,created_time,message_tags', filter: S.replies ? 'stream' : 'toplevel', order: 'chronological', limit: '100' }, p.access_token);
      truncated = r.truncated; host = p.name;
      for (const c of r.data) {
        if (!c.from) { missing++; continue; }
        rows.push({ name: c.from.name, id: c.from.id, text: c.message || '', time: c.created_time || '', tags: (c.message_tags || []).filter(t => t.type !== 'page' || t.id !== p.id).map(t => t.name) });
      }
    }
    window.LH.setRaw(toCsv(rows), host);
    if (missing) window.LH.toast(`有 ${missing} 則留言 Facebook 沒有提供留言者，已略過`);
    else if (truncated) window.LH.toast('留言太多，只匯入前面的部分');
  }

  async function grabYoutube(url) {
    const r = await fetch('/api/youtube?' + new URLSearchParams({ v: url }));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'YouTube 匯入失敗');
    window.LH.setRaw(toCsv(j.comments), '');
    if (j.truncated) window.LH.toast('留言太多，只匯入最新的 5,000 則');
  }

  const run = (msg, fn) => async () => { S.loading = msg; render(); try { await fn(); S.loading = ''; render(); } catch (e) { fail(e); } };

  // ---------- 畫面 ----------
  async function render(plat = window.LH?.plat()) {
    const cfg = await config();
    box.replaceChildren();
    if (S.loading) return box.append(note(S.loading + '…'));
    if (plat === 'th') return box.append(note('Threads 一鍵匯入還沒開放，請先把回覆名單貼到下方。'));
    if (plat === 'yt') {
      if (!cfg.youtube) return box.append(note('網站管理員還沒設定 YouTube API 金鑰，暫時只能貼上留言。'));
      const inp = el('input', { type: 'text', id: 'ytUrl', placeholder: '貼上 YouTube 影片網址', 'aria-label': 'YouTube 影片網址' });
      const go = el('button', { class: 'btn p', on: { click: () => inp.value.trim() ? run('正在讀取 YouTube 留言', () => grabYoutube(inp.value.trim()))() : window.LH.toast('請先貼上影片網址') } }, '抓留言');
      return box.append(el('div', { class: 'row' }, inp, go));
    }
    // fb / ig
    if (!cfg.fbAppId) return box.append(note('網站管理員還沒設定 Facebook App，暫時只能貼上留言或匯入 CSV。'));
    loadSdk(cfg.fbAppId, cfg.graphVersion).catch(() => {}); // 先載好，點登入時才不會被擋彈出視窗
    if (!S.token) return box.append(el('div', { class: 'row' }, el('button', { class: 'btn p', on: { click: run('等待 Facebook 登入', () => login(plat)) } }, plat === 'ig' ? '用 Facebook 登入（讀取 IG）' : '登入 Facebook')));
    const pages = plat === 'ig' ? S.pages.filter(p => p.instagram_business_account) : S.pages;
    if (S.page && !pages.some(p => p.id === S.page)) { S.page = ''; S.posts = []; S.post = ''; }
    const who = el('div', { class: 'row who' }, `已登入：${S.user}`, el('button', { class: 'btn s', on: { click: logout } }, '登出'));
    if (!pages.length) return box.append(who, note(plat === 'ig' ? '你管理的粉專都沒有連結 IG 專業帳號。' : '沒有可管理的粉專。'));
    const selPage = el('select', { 'aria-label': plat === 'ig' ? 'IG 帳號' : '粉絲專頁', on: { change: e => { S.page = e.target.value; run('正在讀取貼文', () => loadPosts(plat))(); } } },
      el('option', { value: '' }, plat === 'ig' ? '選擇 IG 帳號' : '選擇粉絲專頁'),
      pages.map(p => el('option', { value: p.id, selected: p.id === S.page }, plat === 'ig' ? '@' + (p.instagram_business_account.username || p.name) : p.name)));
    const selPost = el('select', { 'aria-label': '貼文', disabled: !S.posts.length, on: { change: e => { S.post = e.target.value; render(); } } },
      el('option', { value: '' }, S.page ? (S.posts.length ? '選擇貼文' : '這個帳號沒有貼文') : '先選帳號'),
      S.posts.map(p => el('option', { value: p.id, selected: p.id === S.post }, p.label)));
    const rep = el('label', { class: 'row who' }, el('input', { type: 'checkbox', checked: S.replies, on: { change: e => { S.replies = e.target.checked; } } }), '包含留言底下的回覆');
    const go = el('button', { class: 'btn p', disabled: !S.post, on: { click: run('正在匯入留言', () => grab(plat)) } }, '抓留言');
    box.append(who, el('div', { class: 'row' }, selPage), el('div', { class: 'row' }, selPost), el('div', { class: 'row' }, rep, go));
  }

  window.LHImport = { render: p => render(p) };
  render();
}
