// 從平台匯入留言：Facebook 粉專、Instagram 專業帳號（經 Facebook 登入）、YouTube（伺服器端 API）。
// 權杖只放在這個分頁的記憶體，不存瀏覽器、不送到我們的伺服器。
{
  const box = document.getElementById('imp');
  const S = { cfg: null, sdk: null, sdkFailed: false, token: '', kind: '', user: '', pages: [], page: '', posts: [], post: '', plat: '', loading: '', replies: false, status: '', gen: 0 };
  const FB_SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_read_user_content', 'business_management'];
  const IG_SCOPES = [...FB_SCOPES, 'instagram_basic', 'instagram_manage_comments'];
  const MAX_PAGES = 100;
  const LOGIN_TIMEOUT = 120000;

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
  const put = (...n) => box.append(...n.filter(Boolean)); // 略過空的狀態列

  async function config() {
    if (S.cfg) return S.cfg;
    try {
      const r = await fetch('/api/config');
      if (r.ok) S.cfg = await r.json(); // 失敗不快取，下次 render 再試
    } catch {}
    return S.cfg || {};
  }

  // ---------- Facebook SDK 與 Graph API ----------
  function loadSdk(appId, version) {
    if (S.sdk) return S.sdk;
    S.sdk = new Promise((ok, no) => {
      const t = setTimeout(() => { S.sdk = null; S.sdkFailed = true; no(new Error('Facebook 登入元件載入逾時，請檢查網路或擋廣告外掛')); }, 15000);
      window.fbAsyncInit = () => { clearTimeout(t); FB.init({ appId, version, cookie: false, xfbml: false }); ok(window.FB); };
      const s = document.createElement('script');
      s.src = 'https://connect.facebook.net/zh_TW/sdk.js'; s.async = true; s.crossOrigin = 'anonymous';
      s.onerror = () => { clearTimeout(t); S.sdk = null; S.sdkFailed = true; s.remove(); no(new Error('Facebook 登入元件載入失敗，請檢查網路或擋廣告外掛')); };
      document.head.append(s);
    });
    return S.sdk;
  }

  class GraphError extends Error {}
  function graphMessage(e) {
    const c = e?.code;
    if (c === 190) return 'Facebook 登入已過期，請重新登入';
    if (c === 10 || c === 200 || c === 100 && /permission/i.test(e.message || '')) return 'Facebook 權限不足，請登出後重新登入並勾選所有權限';
    if ([4, 17, 32, 613].includes(c)) return 'Facebook 呼叫太頻繁，請稍後再試';
    if (c === 1) return 'Facebook 暫時無法提供這麼多資料，請稍後再試';
    return 'Facebook：' + (e?.message || '未知錯誤');
  }
  async function graph(path, params, token) {
    let url;
    if (path.startsWith('https://')) {
      if (new URL(path).host !== 'graph.facebook.com') throw new GraphError('Facebook 回傳了不明的分頁網址');
      url = path;
    } else url = `https://graph.facebook.com/${S.cfg.graphVersion}/${path}?${new URLSearchParams({ ...params, access_token: token })}`;
    const r = await fetch(url);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) {
      const err = new GraphError(graphMessage(j.error || { message: `HTTP ${r.status}` }));
      err.code = j.error?.code;
      throw err;
    }
    return j;
  }
  // 跟著 paging.next 抓完；中途失敗時保留已抓到的資料並回報
  async function all(path, params, token, maxPages = MAX_PAGES) {
    const out = []; let j = await graph(path, params, token), n = 1, truncated = false, error = null;
    out.push(...(j.data || []));
    while (j.paging?.next) {
      if (n >= maxPages) { truncated = true; break; }
      try { j = await graph(j.paging.next); } catch (e) { error = e; break; }
      n++; out.push(...(j.data || []));
    }
    return { data: out, truncated, error };
  }

  async function login(plat) {
    const FB = await loadSdk(S.cfg.fbAppId, S.cfg.graphVersion);
    const want = plat === 'ig' ? IG_SCOPES : FB_SCOPES;
    const resp = await Promise.race([
      new Promise(r => FB.login(r, { scope: want.join(','), auth_type: 'rerequest', return_scopes: true })),
      new Promise((_, no) => setTimeout(() => no(new Error('等太久沒有完成登入，請再按一次（若沒看到視窗，請允許彈出視窗）')), LOGIN_TIMEOUT)),
    ]);
    if (!resp?.authResponse) throw new Error('沒有完成 Facebook 登入');
    const granted = String(resp.authResponse.grantedScopes || '').split(',');
    const lack = resp.authResponse.grantedScopes ? want.filter(s => !granted.includes(s) && s !== 'business_management') : [];
    const noBiz = resp.authResponse.grantedScopes && !granted.includes('business_management');
    S.token = resp.authResponse.accessToken;
    S.kind = plat === 'ig' && !lack.length ? 'ig' : 'fb';
    const me = await graph('me', { fields: 'name' }, S.token);
    S.user = me.name || '';
    const { data, truncated, error } = await all('me/accounts', { fields: 'id,name,access_token,instagram_business_account{id,username}', limit: '100' }, S.token);
    S.pages = data; S.page = ''; S.posts = []; S.post = '';
    const warn = [];
    if (noBiz) warn.push('沒有授權「企業管理」，放在 Meta 企業管理平台裡的粉專不會列出。');
    if (truncated || error) warn.push('粉專清單沒有讀完整。');
    S.status = warn.join('');
    if (lack.length) throw new Error('登入時沒有勾選這些權限：' + lack.join('、') + '，匯入可能失敗');
    if (!data.length) throw new Error('這個帳號沒有可管理的粉專，或登入時沒有勾選粉專');
  }
  function clearLogin() { Object.assign(S, { token: '', kind: '', user: '', pages: [], page: '', posts: [], post: '' }); }
  function logout() {
    try { window.FB?.logout(() => {}); } catch {}
    clearLogin(); S.status = ''; render();
  }
  const curPage = () => S.pages.find(p => p.id === S.page);

  async function loadPosts(plat, gen) {
    const p = curPage(); S.posts = []; S.post = '';
    if (!p) return;
    if (plat === 'ig') {
      const { data, truncated, error } = await all(`${p.instagram_business_account.id}/media`, { fields: 'id,caption,timestamp,comments_count', limit: '50' }, p.access_token, 4);
      if (gen !== S.gen) return;
      postNote(truncated, error);
      S.posts = data.map(m => ({ id: m.id, label: label(m.timestamp, m.caption, m.comments_count) }));
    } else {
      const { data, truncated, error } = await all(`${p.id}/posts`, { fields: 'id,message,created_time,comments.summary(true).limit(0)', limit: '50' }, p.access_token, 4);
      if (gen !== S.gen) return;
      postNote(truncated, error);
      S.posts = data.map(m => ({ id: m.id, label: label(m.created_time, m.message, m.comments?.summary?.total_count) }));
    }
  }
  function postNote(truncated, error) {
    S.status = error ? `貼文清單讀到一半出錯（${error.message}），只列出前面的貼文。` : truncated ? '只列出最近 200 篇貼文。' : '';
  }
  function label(time, text, count) {
    const d = toDate(time);
    const t = d ? `${d.getMonth() + 1}/${d.getDate()} ` : '';
    const s = [...String(text || '（沒有文字）').replace(/\s+/g, ' ')].slice(0, 28).join('');
    return `${t}${s}${count != null ? `（${count} 則留言）` : ''}`;
  }
  // Graph 的 +0000 沒有冒號，Safari 解析不了；統一轉成標準 ISO
  function toDate(s) {
    if (!s) return null;
    const d = new Date(String(s).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    return isNaN(d) ? null : d;
  }
  const iso = s => toDate(s)?.toISOString() || '';

  // 只給頁面自己的解析器讀，不加試算表公式防護（那個在「複製為 CSV」才做）
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const toCsv = rows => '名稱,留言,時間,帳號ID,標記\n' + rows.map(r => [r.name, r.text, iso(r.time), r.id, (r.tags || []).map(t => t.replace(/\|/g, '/')).join('|')].map(q).join(',')).join('\n');

  function report(n, { missing = 0, truncated = false, error = null, extra = '' }) {
    const parts = [`已匯入 ${n} 則留言。`];
    if (missing) parts.push(`有 ${missing} 則 Facebook 沒提供留言者，已略過。`);
    if (truncated) parts.push('留言太多，只匯入前面的部分。');
    if (extra) parts.push(extra);
    if (error) parts.push(`讀到一半出錯（${error.message}），名單可能不完整，建議重抓。`);
    S.status = parts.join('');
  }

  async function grab(plat, gen) {
    const p = curPage();
    let rows = [], r, missing = 0, host = '', hostId = '', replyCut = 0;
    if (plat === 'ig') {
      const fields = 'id,text,timestamp,username,from{id,username}' + (S.replies ? ',replies.limit(50){id,text,timestamp,username,from{id,username}}' : '');
      r = await all(`${S.post}/comments`, { fields, limit: '50' }, p.access_token);
      host = p.instagram_business_account.username || ''; hostId = p.instagram_business_account.id;
      const push = c => rows.push({ name: c.username || c.from?.username || '', id: c.from?.id || '', text: c.text || '', time: c.timestamp || '' });
      for (const c of r.data) {
        push(c);
        for (const x of c.replies?.data || []) push(x);
        if (c.replies?.paging?.next) { // 回覆超過一頁：逐則補抓剩下的
          const more = await all(c.replies.paging.next);
          for (const x of more.data) push(x);
          if (more.truncated || more.error) replyCut++;
        }
      }
    } else {
      r = await all(`${S.post}/comments`, { fields: 'id,from{id,name},message,created_time,message_tags', filter: S.replies ? 'stream' : 'toplevel', order: 'chronological', limit: '100' }, p.access_token);
      host = p.name; hostId = p.id;
      for (const c of r.data) {
        if (!c.from) { missing++; continue; }
        rows.push({ name: c.from.name, id: c.from.id, text: c.message || '', time: c.created_time || '', tags: (c.message_tags || []).filter(t => t.id !== p.id).map(t => t.name) });
      }
    }
    if (gen !== S.gen) return; // 匯入途中切換了平台，丟棄
    if (!window.LH.setRaw(toCsv(rows), { name: host, id: hostId })) throw new Error('開獎中，請等開獎結束再匯入');
    report(rows.length, { missing, truncated: r.truncated, error: r.error, extra: replyCut ? `有 ${replyCut} 則留言的回覆沒有讀完整。` : '' });
  }

  async function grabYoutube(url, gen) {
    const r = await fetch('/api/youtube?' + new URLSearchParams({ v: url }));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'YouTube 匯入失敗');
    if (gen !== S.gen) return;
    if (!window.LH.setRaw(toCsv(j.comments), null)) throw new Error('開獎中，請等開獎結束再匯入');
    report(j.comments.length, { truncated: j.truncated, extra: '只包含最上層留言，不含回覆。' });
  }

  const run = (msg, fn) => async () => {
    if (S.loading) return;
    const gen = S.gen;
    S.loading = msg; S.status = ''; render();
    try { await fn(gen); }
    catch (e) {
      if (e.code === 190) clearLogin();
      if (gen === S.gen) S.status = e.message || String(e);
    }
    if (gen === S.gen) { S.loading = ''; render(); } // 已換平台的舊工作不動新平台的狀態
  };

  // ---------- 畫面 ----------
  async function render(plat = window.LH?.plat()) {
    if (plat !== S.plat) { // 換平台：取消進行中的匯入，清掉上一個平台的選擇
      S.plat = plat; S.gen++; S.loading = ''; S.status = ''; S.page = ''; S.posts = []; S.post = '';
    }
    const cfg = await config();
    if (plat !== S.plat) return; // 等設定時又換了平台，交給較新的 render
    box.replaceChildren();
    const status = S.status ? el('p', { class: 'meta', role: 'status' }, S.status) : null;
    if (S.loading) return put(note(S.loading + '…'));
    if (plat === 'th') return put(note('Threads 一鍵匯入還沒開放，請先把回覆名單貼到下方。'));
    if (plat === 'yt') {
      if (!cfg.youtube) return put(note('網站管理員還沒設定 YouTube API 金鑰，暫時只能貼上留言。'));
      const inp = el('input', { type: 'text', id: 'ytUrl', placeholder: '貼上 YouTube 影片網址', 'aria-label': 'YouTube 影片網址' });
      const go = el('button', { class: 'btn p', on: { click: () => inp.value.trim() ? run('正在讀取 YouTube 留言', g => grabYoutube(inp.value.trim(), g))() : window.LH.toast('請先貼上影片網址') } }, '抓留言');
      return put(el('div', { class: 'row' }, inp, go), status);
    }
    // fb / ig
    if (!cfg.fbAppId) return put(note('網站管理員還沒設定 Facebook App，暫時只能貼上留言或匯入 CSV。'));
    if (!S.sdkFailed) loadSdk(cfg.fbAppId, cfg.graphVersion).catch(() => {}); // 先載好，點登入時才不會被擋彈出視窗
    const loginBtn = text => el('button', { class: 'btn p', on: { click: () => { S.sdkFailed = false; run('等待 Facebook 登入', () => login(plat))(); } } }, text);
    if (!S.token) return put(el('div', { class: 'row' }, loginBtn(plat === 'ig' ? '用 Facebook 登入（讀取 IG）' : '登入 Facebook')), status);
    const who = el('div', { class: 'row who' }, `已登入：${S.user}`, el('button', { class: 'btn s', on: { click: logout } }, '登出'));
    if (plat === 'ig' && S.kind !== 'ig') return put(who, note('目前的登入沒有 Instagram 權限，請再授權一次。'), el('div', { class: 'row' }, loginBtn('授權讀取 Instagram')), status);
    const pages = plat === 'ig' ? S.pages.filter(p => p.instagram_business_account) : S.pages;
    if (!pages.length) return put(who, note(plat === 'ig' ? '你管理的粉專都沒有連結 IG 專業帳號。' : '沒有可管理的粉專。'), status);
    const selPage = el('select', { 'aria-label': plat === 'ig' ? 'IG 帳號' : '粉絲專頁', on: { change: e => { S.page = e.target.value; run('正在讀取貼文', g => loadPosts(plat, g))(); } } },
      el('option', { value: '' }, plat === 'ig' ? '選擇 IG 帳號' : '選擇粉絲專頁'),
      pages.map(p => el('option', { value: p.id, selected: p.id === S.page }, plat === 'ig' ? '@' + (p.instagram_business_account.username || p.name) : p.name)));
    const selPost = el('select', { 'aria-label': '貼文', disabled: !S.posts.length, on: { change: e => { S.post = e.target.value; render(); } } },
      el('option', { value: '' }, S.page ? (S.posts.length ? '選擇貼文' : '這個帳號沒有貼文') : '先選帳號'),
      S.posts.map(p => el('option', { value: p.id, selected: p.id === S.post }, p.label)));
    const rep = el('label', { class: 'row who' }, el('input', { type: 'checkbox', checked: S.replies, on: { change: e => { S.replies = e.target.checked; } } }), '包含留言底下的回覆');
    const go = el('button', { class: 'btn p', disabled: !S.post, on: { click: run('正在匯入留言', g => grab(plat, g)) } }, '抓留言');
    put(who, el('div', { class: 'row' }, selPage), el('div', { class: 'row' }, selPost), el('div', { class: 'row' }, rep, go), status);
  }

  window.LHImport = { render: p => render(p) };
  render();
}
