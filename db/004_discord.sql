-- 工作區連結過的 Discord 伺服器。不保存任何使用者權杖，每次匯入都用機器人重新確認這個人的權限
create table discord_guilds (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  guild_id text not null,
  name text not null,
  discord_user_id text not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, guild_id)
);
create index on discord_guilds (guild_id);
alter table discord_guilds enable row level security;
