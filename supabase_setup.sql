-- Run this once in your Supabase Dashboard -> SQL Editor -> New Query

create table if not exists store_config (
  id text primary key,
  data jsonb not null
);

create table if not exists products (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists orders (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);

-- Create private storage bucket for PDFs, QR codes, covers, and payment screenshots
insert into storage.buckets (id, name, public)
values ('store-assets', 'store-assets', false)
on conflict (id) do nothing;

grant usage on schema public to service_role;
grant all on table public.store_config, public.products, public.orders to service_role;
