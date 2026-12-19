-- JM Alumni Meet 2027 : run this whole script once in Neon > SQL Editor.
-- Safe to run again (it never deletes data).

create table if not exists reg (
  id      text primary key,
  token   text not null,
  created text not null,
  status  text not null default 'PENDING',   -- PENDING / VERIFY / PAID / FAILED
  txn     text,
  mailed  int  not null default 0,
  "name" text,
  "school_name" text,
  "gender" text,
  "whatsapp" text,
  "phone" text,
  "email" text,
  "job" text,
  "blood" text,
  "sections" text,
  "joined" text,
  "sslc" text,
  "plus2" text,
  "last" text,
  "house" text,
  "house_no" text,
  "native" text,
  "post" text,
  "pin" text,
  "district" text,
  "state" text,
  "city" text,
  "country" text,
  "address" text,
  "consent" text
);
create index if not exists reg_created on reg (created desc);
alter table reg add column if not exists "paid" text;
alter table reg add column if not exists "txn_ref" text;

-- ---------------------------------------------------------------
-- OPTIONAL, run separately BEFORE going live to clear test entries:
-- delete from reg;                      -- removes ALL registrations
-- delete from reg where status <> 'PAID';  -- removes only unpaid/test ones
-- ---------------------------------------------------------------
