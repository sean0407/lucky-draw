-- 登入資料表：欄位名稱由 better-auth 決定
create table auth_users ("id" uuid primary key default gen_random_uuid(), "name" text not null, "email" text not null unique, "emailVerified" boolean not null, "image" text, "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now());
create table auth_sessions ("id" uuid primary key default gen_random_uuid(), "expiresAt" timestamptz not null, "token" text not null unique, "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null, "ipAddress" text, "userAgent" text, "userId" uuid not null references auth_users ("id") on delete cascade);
create table auth_accounts ("id" uuid primary key default gen_random_uuid(), "accountId" text not null, "providerId" text not null, "userId" uuid not null references auth_users ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, "scope" text, "password" text, "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null, unique ("providerId", "accountId"));
create table auth_verifications ("id" uuid primary key default gen_random_uuid(), "identifier" text not null, "value" text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now());
create index on auth_sessions ("userId");
create index on auth_accounts ("userId");
create index on auth_verifications ("identifier");

-- 一人一個工作區。plan 是之後收費用的預留欄位，目前沒有任何功能讀它。
create table workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth_users ("id"),
  plan text not null default 'free',
  created_at timestamptz not null default now()
);

alter table auth_users enable row level security;
alter table auth_sessions enable row level security;
alter table auth_accounts enable row level security;
alter table auth_verifications enable row level security;
alter table workspaces enable row level security;
