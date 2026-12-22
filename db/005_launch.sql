-- 上線版：品牌外觀、邀請加碼、成效統計、兌獎狀態
alter table workspaces add column brand jsonb not null default '{}', add column logo bytea, add column logo_rev int not null default 0;

-- share：邀請朋友用的代碼，和查詢用的報名編號分開，公開出去也查不到自己有沒有中獎。ref：是誰邀請來的
alter table signups add column share text, add column ref text;
create unique index signups_share on signups (campaign_id, share);
create index signups_ref on signups (campaign_id, ref) where ref is not null;

-- 只有每天的次數，沒有任何個人識別資料
create table campaign_stats (
  campaign_id uuid not null references campaigns(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('view', 'signup', 'click')),
  key text not null,
  n int not null default 0,
  primary key (campaign_id, day, kind, key)
);

create table winner_status (
  campaign_id uuid not null references campaigns(id) on delete cascade,
  prize text not null,
  h text not null,
  status text not null check (status in ('contacted', 'replied', 'sent')),
  updated_at timestamptz not null default now(),
  primary key (campaign_id, prize, h)
);
alter table campaign_stats enable row level security;
alter table winner_status enable row level security;
