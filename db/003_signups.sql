-- 活動頁報名。和 entries 分開存：主辦方存檔會整批重寫 entries，不能影響同時進來的報名。
create table signups (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  code text not null,       -- 報名編號，參加者查詢用
  name text not null,
  email text not null,
  email_key text not null,  -- 正規化後的 Email，擋重複報名
  answers jsonb not null default '[]',
  page_rev int not null,    -- 同意的是哪一版活動頁
  created_at timestamptz not null default now(),
  unique (campaign_id, email_key),
  unique (campaign_id, code)
);
create index on signups (campaign_id, created_at);

-- 參加者同意的那一版活動頁，寫入後不能改
create table page_versions (
  campaign_id uuid not null references campaigns(id) on delete cascade,
  rev int not null,
  content jsonb not null,
  at timestamptz not null default now(),
  primary key (campaign_id, rev)
);
create function guard_version() returns trigger language plpgsql as $$ begin raise exception 'IMMUTABLE'; end $$;
create trigger page_versions_guard before update on page_versions for each row execute function guard_version();
alter table page_versions enable row level security;

create function guard_signup() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then raise exception 'IMMUTABLE'; end if;
  if (select status = 'locked' or not page_open or closes_at <= clock_timestamp() from campaigns where id = new.campaign_id) then raise exception 'LOCKED'; end if;
  return new;
end $$;
create trigger signups_guard before insert or update on signups for each row execute function guard_signup();
alter table signups enable row level security;
