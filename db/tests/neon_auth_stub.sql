-- Local stand-in for Neon Auth's schema so migrations and RLS can be tested on plain PostgreSQL.
create schema if not exists neon_auth;
create table if not exists neon_auth."user" (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text,
  "emailVerified" boolean not null default false,
  "createdAt" timestamptz not null default now()
);
