// 抽獎介面：名單解析、篩選、開獎、紀錄。
{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const PL={
  fb:{n:'Facebook',h:'Facebook 留言抽獎',src:'登入 Facebook，選你管理的粉專與貼文，一鍵匯入留言；也可以貼上或匯入 CSV。'},
  ig:{n:'Instagram',h:'Instagram 留言抽獎',src:'用連結 IG 專業帳號的 Facebook 粉專登入，選貼文匯入留言。IG 常見規則是標記好友，建議開啟「標記好友人數」。'},
  th:{n:'Threads',h:'Threads 回覆抽獎',src:'把 Threads 貼文的回覆名單貼上，一行一位。'},
  yt:{n:'YouTube',h:'YouTube 留言抽獎',src:'貼上公開影片網址就能匯入留言，不用登入；也可以貼上留言文字。'}
};
const SAMPLE=`名稱,留言,時間
王小明,我要抽！@陳美玲 @林志強,2026-12-01 10:02
Amy Lin,+1 好想要 @Kevin,2026-12-01 10:15
陳美玲,我要抽 @王小明 @張家豪 @Iris,2026-12-01 11:40
抽獎小幫手官方,感謝大家參加～,2026-12-01 12:00
林志強,哇 好讚,2026-12-01 12:31
王小明,再留一次 @Amy Lin,2026-12-01 13:05
張家豪,我要抽！@陳美玲 @黃怡君,2026-12-02 09:20
Iris Huang,+1 @Amy Lin @王小明,2026-12-02 18:44
黃怡君,我要抽 @Iris Huang @林志強,2026-12-03 08:10
Kevin Wu,我要抽,2026-12-03 21:30
吳佩珊,我要抽 @黃怡君 @吳宗翰,2026-12-04 07:55
吳宗翰,+1 @吳佩珊 @張家豪,2026-12-04 23:59
鄭雅文,我要抽 @Kevin Wu @Iris Huang,2026-12-05 10:00
蔡宜庭,好想要 @鄭雅文,2026-12-05 14:22
許文彬,我要抽 @蔡宜庭 @鄭雅文,2026-12-06 09:01`;
const COLORS=['#c8102e','#e0701a','#127a4a','#1d5fa8','#7a3fb0','#a3195b','#0f7c86','#8a6a00'];
const color=s=>{let h=0;for(const c of s)h=(h*31+c.codePointAt(0))>>>0;return COLORS[h%COLORS.length]};

let st={plat:'fb',raw:'',act:'',prizes:[{name:'',q:1}],f:{fHost:true,fDup:true,fKw:false,fTag:false,fTime:false,fBan:false,fWin:true},host:'',kw:'',tag:2,dl:'',ban:'',hostIds:[]};
let entries=[],ok=[],no=[],tab='ok',result=null,busy=false;
try{const s=JSON.parse(localStorage.getItem('lh-state')||'null');if(s)st={...st,...s,f:{...st.f,...s.f}};if(!PL[st.plat])st.plat='fb';if(!Array.isArray(st.prizes)||!st.prizes.length)st.prizes=[{name:'',q:1}];if(!Array.isArray(st.hostIds))st.hostIds=[]}catch(e){}
const save=()=>{try{localStorage.setItem('lh-state',JSON.stringify(st))}catch(e){}};

function toast(m){const t=$('toast');t.textContent=m;t.classList.add('on');clearTimeout(toast.k);toast.k=setTimeout(()=>t.classList.remove('on'),1800)}

// ---------- 解析 ----------
// 逐字元 CSV：引號內的分隔符與換行不切開
function csvRows(text,d){const rows=[];let row=[],cur='',q=false;for(let i=0;i<text.length;i++){const c=text[i];if(q){if(c=='"'&&text[i+1]=='"'){cur+='"';i++}else if(c=='"')q=false;else cur+=c}else if(c=='"')q=true;else if(c==d){row.push(cur.trim());cur=''}else if(c=='\n'||c=='\r'){if(c=='\r'&&text[i+1]=='\n')i++;row.push(cur.trim());cur='';if(row.some(Boolean))rows.push(row);row=[]}else cur+=c}row.push(cur.trim());if(row.some(Boolean))rows.push(row);return rows}
function parseTime(s){if(!s)return null;s=String(s).trim();
  if(/^\d{10,13}$/.test(s))return new Date(s.length==10?s*1000:+s);
  if(/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s)){const t=new Date(s);return isNaN(t)?null:t}
  const m=s.match(/(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:\s*(上午|下午|AM|PM|am|pm)?\s*[ T]?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|am|pm)?)?/);if(!m)return null;
  let h=+(m[5]||0);const ap=(m[4]||m[8]||'').toLowerCase();if((ap=='下午'||ap=='pm')&&h<12)h+=12;if((ap=='上午'||ap=='am')&&h==12)h=0;
  return new Date(+m[1],m[2]-1,+m[3],h,+(m[6]||0),+(m[7]||0))}
const NK=['名稱','姓名','name','user','username','帳號','作者','author','暱稱'],CK=['留言','內容','comment','text','message','回覆','訊息'],TK=['時間','日期','time','date','timestamp','created'];
const isHead=(h,keys)=>h.length<=16&&keys.some(k=>h==k||h.startsWith(k)||h.endsWith(k));
const norm=s=>String(s).normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
function parse(text){
  text=text.trim();if(!text)return[];
  const first=text.split(/\r?\n/)[0],d=first.includes('\t')?'\t':',';
  const head=csvRows(first,d)[0].map(h=>h.toLowerCase());
  const find=keys=>head.findIndex(h=>isHead(h,keys));
  const ni=find(NK),ci=find(CK),ti=find(TK),ii=head.findIndex(h=>['id','帳號id','uid','channelid','userid'].includes(h)),gi=head.findIndex(h=>h=='標記'||h=='tags'),out=[];
  if(ni>=0&&(ci>=0||ti>=0)&&head.length>1){
    csvRows(text,d).slice(1).forEach(c=>{
      let txt=ci>=0?c[ci]||'':'';
      // 留言含沒加引號的逗號：多出來的欄位併回留言
      if(ci>=0&&c.length>head.length){const extra=c.length-head.length;txt=c.slice(ci,ci+extra+1).join(d==','?',':' ');c=[...c.slice(0,ci),txt,...c.slice(ci+extra+1)]}
      out.push({name:c[ni]||'',text:txt,time:ti>=0?parseTime(c[ti]):null,id:ii>=0?c[ii]||'':'',tagsRaw:gi>=0?c[gi]||'':null})});
  }else{
    text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean).forEach(l=>{const m=l.match(/^(.+?)\s*(?:\t|：|:|,|，)\s*(.*)$/);out.push(m?{name:m[1],text:m[2],time:null}:{name:l,text:'',time:null})});
  }
  return out.filter(e=>e.name).map((e,i)=>{
    const self=norm(e.name),seen=new Set();
    for(const t of e.text.matchAll(/(^|[^A-Za-z0-9._%+-])@([^\s@,，、]+(?:\s[A-Z][a-z]+)?)/g)){const k=norm(t[2]);if(k&&k!=self)seen.add(k)}
    // 匯入的 FB 資料：標記欄是平台給的被標記名單（留言內文不一定有 @）
    if(e.tagsRaw)for(const t of e.tagsRaw.split('|')){const k=norm(t);if(k&&k!=self)seen.add(k)}
    return {...e,i,tagSet:seen,tags:seen.size}});
}
const ukey=e=>e.id?'#'+e.id:norm(e.name);
const list=s=>s.split(/[,，、;；\n]/).map(norm).filter(Boolean);

// ---------- 篩選 ----------
function filter(){
  entries=parse(st.raw);ok=[];no=[];
  const host=list(st.host),ban=list(st.ban),kw=list(st.kw),seen=new Set(),dl=st.dl?new Date(st.dl):null,f=st.f;
  for(const e of entries){
    const k=norm(e.name),dk=ukey(e);let r='';
    if(f.fHost&&(host.includes(k)||e.id&&st.hostIds.includes(e.id)))r='主辦帳號';
    else if(f.fBan&&ban.includes(k))r='黑名單';
    else if(f.fKw&&kw.length&&!kw.some(w=>e.text.toLowerCase().includes(w)))r='未含關鍵字';
    else if(f.fTag&&[...e.tagSet].filter(x=>!host.includes(x)).length<Math.max(1,+st.tag||1))r=`標記 ${[...e.tagSet].filter(x=>!host.includes(x)).length} 人`;
    else if(f.fTime&&dl&&(!e.time||e.time>dl))r=e.time?'超過截止時間':'無時間';
    else if(f.fDup&&seen.has(dk))r='重複留言';
    if(r)no.push({...e,r});else{ok.push(e);seen.add(dk)}
  }
  $('sAll').textContent=entries.length;$('sOk').textContent=ok.length;
  $('sQ').textContent=st.prizes.reduce((a,p)=>a+(+p.q||0),0);
  $('tOk').textContent=`${ok.length} 筆符合`;$('tNo').textContent=`${no.length} 筆不符合`;
  renderList();
}
function fmt(t){return t?`${t.getMonth()+1}/${t.getDate()} ${String(t.getHours()).padStart(2,'0')}:${String(t.getMinutes()).padStart(2,'0')}`:''}
function renderList(){
  const q=$('q').value.trim().toLowerCase(),arr=(tab=='ok'?ok:no).filter(e=>!q||e.name.toLowerCase().includes(q)||e.text.toLowerCase().includes(q));
  $('list').innerHTML=arr.length?arr.slice(0,500).map(e=>`<div class="it"><div class="av" style="background:${color(e.name)}">${esc([...e.name][0])}</div><div><div class="n">${esc(e.name)}</div><div class="t">${esc(e.text)||'（無留言內容）'}</div></div><div>${e.r?`<span class="tag">${esc(e.r)}</span>`:`<span class="meta num" style="margin:0">${fmt(e.time)}</span>`}</div></div>`).join('')+(arr.length>500?`<div class="empty">另有 ${arr.length-500} 筆未顯示</div>`:''):`<div class="empty">${entries.length?'沒有符合的資料':'還沒有名單，貼上留言或按「載入範例」'}</div>`;
}

// ---------- 介面 ----------
function renderPlat(){
  $('plat').innerHTML=Object.entries(PL).map(([k,p])=>`<button data-k="${k}" aria-pressed="${k==st.plat}">${p.n}</button>`).join('');
  $('title').textContent=PL[st.plat].h;window.LHImport?.render(st.plat);$('srcHint').textContent=PL[st.plat].src;document.title=PL[st.plat].n+' 抽獎小幫手';
}
function renderPrizes(){
  $('prizes').innerHTML=st.prizes.map((p,i)=>`<div class="prize"><input type="text" data-i="${i}" data-k="name" value="${esc(p.name)}" placeholder="獎品 ${i+1} 名稱" aria-label="獎品 ${i+1} 名稱"><input type="number" class="num" min="1" data-i="${i}" data-k="q" value="${esc(p.q)}" aria-label="名額"><button class="x" data-del="${i}" aria-label="刪除獎品 ${i+1}" ${st.prizes.length<2?'disabled':''}>×</button></div>`).join('');
}
function load(){
  $('raw').value=st.raw;$('act').value=st.act;$('host').value=st.host;$('kw').value=st.kw;$('tag').value=st.tag;$('dl').value=st.dl;$('ban').value=st.ban;
  for(const k in st.f)if($(k))$(k).checked=st.f[k];
  renderPlat();renderPrizes();filter();renderHist();
}

// ---------- 亂數與開獎 ----------
function rand(n){const lim=Math.floor(0x100000000/n)*n,b=new Uint32Array(1);do crypto.getRandomValues(b);while(b[0]>=lim);return b[0]%n}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const still=matchMedia('(prefers-reduced-motion: reduce)');
let fast=false;
async function spin(pool,winner){
  const box=$('names');
  if(still.matches||fast){box.style.transition='none';box.style.transform='translateY(0)';box.innerHTML=`<div></div><div>${esc(winner)}</div><div></div>`;return}
  const n=28,seq=Array.from({length:n},()=>pool[rand(pool.length)].name);seq.push(winner,'');
  box.style.transition='none';box.style.transform='translateY(0)';
  box.innerHTML='<div></div>'+seq.map(s=>`<div>${esc(s)}</div>`).join('');
  box.offsetHeight;
  box.style.transition='transform 1.7s cubic-bezier(.12,.75,.2,1)';
  box.style.transform=`translateY(-${n*64}px)`;
  await sleep(1750);
}
async function draw(){
  if(busy)return;filter();
  const total=st.prizes.reduce((a,p)=>a+(+p.q||0),0);
  if(!ok.length){toast('沒有符合資格的名單');return}
  if(total<1){toast('請設定至少 1 個名額');return}
  busy=true;$('go').disabled=true;$('go').textContent='開獎中…';for(const c of document.querySelectorAll('main .col'))c.inert=true;
  fast=total>8;const okN=ok.length,noN=no.length;
  try{
  let pool=ok.slice();result={act:st.act||'未命名抽獎',at:new Date(),plat:PL[st.plat].n,count:ok.length,prizes:[]};
  $('resCard').hidden=false;$('res').innerHTML='';$('resHint').textContent=result.act;$('proof').textContent='';
  for(const [pi,p] of st.prizes.entries()){
    const pr={name:p.name||`獎品 ${pi+1}`,q:+p.q||0,w:[]};result.prizes.push(pr);
    if(!st.f.fWin)pool=ok.slice();
    const el=document.createElement('div');el.className='pz';el.innerHTML=`<h3><span>${esc(pr.name)}</span><span class="meta num" style="margin:0">${pr.q} 名</span></h3>`;$('res').appendChild(el);
    for(let k=0;k<pr.q;k++){
      if(!pool.length){el.insertAdjacentHTML('beforeend',`<div class="meta">名單不足，剩餘 ${pr.q-k} 名從缺</div>`);break}
      const idx=rand(pool.length),w=pool[idx];
      $('reelInfo').textContent=`${pr.name}・第 ${k+1}/${pr.q} 位`;
      await spin(pool,w.name);
      pr.w.push(w);
      if(st.f.fWin){const key=ukey(w);pool=pool.filter(e=>ukey(e)!=key)}else pool.splice(idx,1);
      $('sr').textContent=`${pr.name}：${w.name}`;
      el.insertAdjacentHTML('beforeend',`<div class="wn"><div class="av" style="background:${color(w.name)}">${esc([...w.name][0])}</div><span class="n">${esc(w.name)}</span><span class="t">${esc([...w.text].slice(0,40).join(''))}${[...w.text].length>40?'…':''}</span></div>`);
    }
  }
  const t=result.at;
  saveHist(result);
  $('proof').textContent=`開獎時間 ${t.getFullYear()}/${t.getMonth()+1}/${t.getDate()} ${t.toLocaleTimeString('zh-TW',{hour12:false})}・${result.plat}・符合資格 ${okN} 筆・不符合 ${noN} 筆`;
  $('reelInfo').textContent='開獎完成';
  }catch(err){toast('開獎中斷，請重試');$('reelInfo').textContent='開獎中斷'}
  finally{$('go').disabled=false;$('go').textContent='重新開獎';busy=false;for(const c of document.querySelectorAll('main .col'))c.inert=false}
  renderHist();$('resCard').scrollIntoView({behavior:still.matches?'auto':'smooth',block:'nearest'});
}
function saveHist(r){try{const h=JSON.parse(localStorage.getItem('lh-hist')||'[]');h.unshift({act:r.act,at:+r.at,plat:r.plat,count:r.count,prizes:r.prizes.map(p=>({name:p.name,w:p.w.map(w=>w.name)}))});localStorage.setItem('lh-hist',JSON.stringify(h.slice(0,20)))}catch(e){}}
function renderHist(){
  let h=[];try{h=JSON.parse(localStorage.getItem('lh-hist')||'[]');if(!Array.isArray(h))h=[]}catch(e){}
  try{$('histList').innerHTML=h.length?h.map(r=>{const d=new Date(r.at);return `<p><b>${esc(r.act)}</b>（${esc(r.plat)}，${d.getMonth()+1}/${d.getDate()} ${d.toLocaleTimeString('zh-TW',{hour12:false,hour:'2-digit',minute:'2-digit'})}，${r.count} 人參加）<br>${r.prizes.map(p=>esc(p.name)+'：'+esc(p.w.join('、')||'從缺')).join('<br>')}</p>`}).join('')+'<button class="btn s" id="hClr">清除紀錄</button>':'尚無紀錄'}catch(e){$('histList').textContent='紀錄格式異常'}
}
async function copy(txt){$('out').value=txt;try{await navigator.clipboard.writeText(txt);toast('已複製')}catch(e){$('outWrap').hidden=false;$('out').focus();$('out').select();toast('無法自動複製，已選取下方文字，請按 Ctrl/⌘+C')}}

// ---------- 事件 ----------
$('plat').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;st.plat=b.dataset.k;if(st.plat=='ig'&&!st.f.fTag){st.f.fTag=true;$('fTag').checked=true}save();renderPlat();filter()});
$('raw').addEventListener('input',()=>{st.raw=$('raw').value;save();filter()});
$('act').addEventListener('input',()=>{st.act=$('act').value;save()});
for(const k of ['host','kw','tag','dl','ban'])$(k).addEventListener('input',()=>{st[k]=$(k).value;if(k=='host'&&!st.host.trim())st.hostIds=[];save();filter()});
for(const k in st.f)$(k)?.addEventListener('change',()=>{st.f[k]=$(k).checked;save();filter()});
$('prizes').addEventListener('input',e=>{const t=e.target;if(t.dataset.i==null)return;st.prizes[+t.dataset.i][t.dataset.k]=t.dataset.k=='q'?Math.min(500,Math.max(1,parseInt(t.value)||1)):t.value;save();filter()});
$('prizes').addEventListener('click',e=>{const b=e.target.closest('[data-del]');if(!b)return;st.prizes.splice(+b.dataset.del,1);save();renderPrizes();filter()});
$('addP').addEventListener('click',()=>{st.prizes.push({name:'',q:1});save();renderPrizes();filter();$('prizes').lastElementChild.querySelector('input').focus()});
$('sample').addEventListener('click',()=>{st.raw=SAMPLE;st.host='抽獎小幫手官方';st.act=st.act||'週年慶留言抽獎';if(st.prizes.length==1&&!st.prizes[0].name)st.prizes=[{name:'頭獎 無線耳機',q:1},{name:'貳獎 咖啡券',q:2}];save();load()});
$('clear').addEventListener('click',()=>{st.raw='';st.hostIds=[];$('raw').value='';save();filter()});
$('file').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;const buf=await f.arrayBuffer();let t=new TextDecoder('utf-8').decode(buf);if(t.includes('\uFFFD')){try{t=new TextDecoder('big5').decode(buf)}catch(x){}}st.raw=t.replace(/^\uFEFF/,'');$('raw').value=st.raw;save();filter();toast(`已匯入 ${entries.length} 筆`);e.target.value=''});
document.querySelector('.tabs').addEventListener('click',e=>{const b=e.target.closest('[data-t]');if(!b)return;tab=b.dataset.t;for(const x of document.querySelectorAll('.tabs button'))x.setAttribute('aria-selected',x==b);renderList()});
$('q').addEventListener('input',renderList);
$('go').addEventListener('click',draw);
$('fileBtn').addEventListener('click',()=>$('file').click());
$('copy').addEventListener('click',()=>{if(!result)return;copy(`【${result.act}】得獎名單\n`+result.prizes.map(p=>`${p.name}：${p.w.map(w=>w.name).join('、')||'從缺'}`).join('\n')+`\n${$('proof').textContent}`)});
$('copyCsv').addEventListener('click',()=>{if(!result)return;const q=s=>{s=String(s);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};copy('獎項,得獎者,留言\n'+result.prizes.flatMap(p=>p.w.map(w=>[p.name,w.name,w.text].map(q).join(','))).join('\n'))});
$('histList').addEventListener('click',e=>{if(e.target.id=='hClr'){try{localStorage.removeItem('lh-hist')}catch(x){}renderHist()}});
// 給 import.js 用：把匯入的名單寫進來源，並把主辦帳號加進排除名單
window.LH={plat:()=>st.plat,toast,
  // 開獎中不接受匯入；host = {name,id} 會自動加進排除主辦帳號
  setRaw(text,host){if(busy)return false;st.raw=text;
    if(host?.id&&!st.hostIds.includes(host.id))st.hostIds=[...st.hostIds,host.id].slice(-20);
    if(host?.name&&!/[,，、;；]/.test(host.name)&&!list(st.host).includes(norm(host.name)))st.host=st.host?st.host+', '+host.name:host.name;
    if(host)st.f.fHost=true;save();load();return true}};
load();
}
