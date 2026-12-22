create table campaigns (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  workspace_id uuid references workspaces(id), -- 主辦方刪除帳號後，已鎖定的抽獎會變成無主，只留驗算資料
  title text not null,
  organizer text not null default '',
  prizes jsonb not null default '[]',
  rules jsonb not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'locked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  locked_at timestamptz,
  excluded jsonb not null default '{}',
  version int not null default 1,
  save_id text,       -- 最後一次儲存的代碼，回應遺失時用來辨認重送
  partial text[] not null default '{}', -- 匯入不完整的來源，開獎時會公開
  purged_at timestamptz,                -- 個資已全部刪除的時間
  social_at timestamptz,                -- 最早一批社群匯入的時間，30 天到期從這裡算
  -- 活動頁
  page jsonb not null default '{}',
  page_open boolean not null default false,
  page_rev int not null default 1,
  closes_at timestamptz,
  retention_days int not null default 90 check (retention_days between 1 and 90),
  image bytea,
  removed int not null default 0 -- 鎖定前被主辦方移除的報名數，會公開
);

create index on campaigns (workspace_id, created_at desc);

create table entries (
  campaign_id uuid not null references campaigns(id) on delete cascade,
  seq int not null,
  source text not null,
  ext_id text not null default '',
  name text not null,
  body text not null default '',
  at timestamptz,
  tags jsonb not null default '[]',
  batch text not null default '',
  primary key (campaign_id, seq)
);

-- 鎖定時產生。h 與 weight 永久公開；name、lookup、salt 到期清空後仍可驗算。
create table participants (
  campaign_id uuid not null references campaigns(id) on delete cascade,
  h text not null,
  weight int not null check (weight > 0),
  salt text,
  person_key text,
  name text,
  label text,          -- 公開用的遮罩名稱
  label_nonce text,
  label_hash text not null, -- 遮罩名稱的承諾，永久公開
  lookup text,
  code text,           -- 報名編號
  primary key (campaign_id, h)
);
create index participants_lookup on participants (campaign_id, lookup);
create index participants_code on participants (campaign_id, code);

create table draws (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id),
  seq int not null check (seq > 0),
  round bigint not null,
  spec jsonb not null,
  commitment text not null,
  created_at timestamptz not null default now(),
  signature text,
  randomness text,
  result jsonb,
  labels jsonb,        -- 得獎者的遮罩名稱與隨機值；到期可清空，不能改
  settled_at timestamptz,
  unique (campaign_id, seq)
);

create table rate_limits (
  bucket text not null,
  slot bigint not null,
  hits int not null default 1,
  primary key (bucket, slot)
);

-- 獨立成函式，測試才能換成固定時間
create function app_now() returns timestamptz language sql volatile as 'select clock_timestamp()';

-- 鎖定後不可竄改，資料庫層再擋一次
create function guard_campaign() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'locked' then raise exception 'LOCKED'; end if;
    return old;
  end if;
  if new.workspace_id is distinct from old.workspace_id and new.workspace_id is not null then raise exception 'LOCKED'; end if;
  -- 刪除個資時可以清空活動頁和排除帳號清單（公開承諾裡只有數量），其他情況鎖定後都不能改
  if new.purged_at is not null and new.page = '{}' then new.page_rev := old.page_rev; old.page := new.page; end if;
  if new.purged_at is not null and new.rules = old.rules || '{"hosts":[],"block":[]}' then old.rules := new.rules; end if;
  if old.purged_at is not null and new.purged_at is null then raise exception 'LOCKED'; end if;
  if old.status = 'locked' and (new.status, new.title, new.organizer, new.prizes, new.rules, new.slug, new.locked_at, new.excluded, new.page, new.page_rev, new.closes_at, new.removed, new.partial)
     is distinct from (old.status, old.title, old.organizer, old.prizes, old.rules, old.slug, old.locked_at, old.excluded, old.page, old.page_rev, old.closes_at, old.removed, old.partial)
  then raise exception 'LOCKED'; end if;
  -- 保存期限只能縮短
  if old.status = 'locked' and new.retention_days > old.retention_days then raise exception 'LOCKED'; end if;
  return new;
end $$;
create trigger campaigns_guard before update or delete on campaigns for each row execute function guard_campaign();

-- 鎖定後名單只能刪除（保存期限到期），不能新增或修改
create function guard_entry() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.campaign_id <> old.campaign_id then raise exception 'IMMUTABLE'; end if;
  if (select status from campaigns where id = new.campaign_id) = 'locked' then raise exception 'LOCKED'; end if;
  return new;
end $$;
create trigger entries_guard before insert or update on entries for each row execute function guard_entry();

create function guard_participant() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'IMMUTABLE'; end if;
  if tg_op = 'INSERT' then
    if (select status from campaigns where id = new.campaign_id) = 'locked' then raise exception 'LOCKED'; end if;
    return new;
  end if;
  if (new.campaign_id, new.h, new.weight, new.label_hash) is distinct from (old.campaign_id, old.h, old.weight, old.label_hash)
     or (new.name is not null and new.name is distinct from old.name)
     or (new.lookup is not null and new.lookup is distinct from old.lookup)
     or (new.salt is not null and new.salt is distinct from old.salt)
     or (new.code is not null and new.code is distinct from old.code)
     or (new.label is not null and new.label is distinct from old.label)
     or (new.label_nonce is not null and new.label_nonce is distinct from old.label_nonce)
     or (new.person_key is not null and new.person_key is distinct from old.person_key)
  then raise exception 'IMMUTABLE'; end if;
  return new;
end $$;
create trigger participants_guard before insert or update or delete on participants for each row execute function guard_participant();

create function guard_draw() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'IMMUTABLE'; end if;
  if tg_op = 'INSERT' then
    -- 建立時間由資料庫決定；drand 輪次（創世 1692803367，每 3 秒一輪）必須還沒公布
    new.created_at := app_now();
    if 1692803367 + (new.round - 1) * 3 <= extract(epoch from new.created_at) + 1 then raise exception 'ROUND_NOT_FUTURE'; end if;
    if new.settled_at is not null or new.result is not null or new.signature is not null then raise exception 'IMMUTABLE'; end if;
    if (select status from campaigns where id = new.campaign_id) is distinct from 'locked' then raise exception 'NOT_LOCKED'; end if;
    if new.seq <> (select count(*) + 1 from draws where campaign_id = new.campaign_id)
       or exists (select 1 from draws where campaign_id = new.campaign_id and settled_at is null) then raise exception 'IMMUTABLE'; end if;
    return new;
  end if;
  if (new.id, new.campaign_id, new.seq, new.round, new.spec, new.commitment, new.created_at)
     is distinct from (old.id, old.campaign_id, old.seq, old.round, old.spec, old.commitment, old.created_at)
     or (old.settled_at is not null and (new.signature, new.randomness, new.result, new.settled_at) is distinct from (old.signature, old.randomness, old.result, old.settled_at))
     -- 名稱不能改；只有個資已經清空的人可以從這裡拿掉
     or (old.settled_at is not null and new.labels is distinct from old.labels and (
       exists (select 1 from jsonb_each(new.labels) x(k, v) where old.labels->k is distinct from v)
       or exists (select 1 from jsonb_object_keys(old.labels) k join participants p on p.campaign_id = old.campaign_id and p.h = k where p.label is not null and not coalesce(new.labels, '{}') ? k)))
  then raise exception 'IMMUTABLE'; end if;
  return new;
end $$;
-- 提交交易的當下再檢查一次：不能開著交易等亂數公布後才決定要不要提交
create function guard_draw_commit() returns trigger language plpgsql as $$
begin
  if 1692803367 + (new.round - 1) * 3 <= extract(epoch from app_now()) + 1 then raise exception 'ROUND_NOT_FUTURE'; end if;
  return null;
end $$;
create constraint trigger draws_commit after insert on draws deferrable initially deferred for each row execute function guard_draw_commit();
create trigger draws_guard before insert or update or delete on draws for each row execute function guard_draw();

-- 只有伺服器的資料庫連線能存取；Supabase 的公開 API（anon、authenticated）一律擋掉
alter table campaigns enable row level security;
alter table entries enable row level security;
alter table participants enable row level security;
alter table draws enable row level security;
alter table rate_limits enable row level security;
