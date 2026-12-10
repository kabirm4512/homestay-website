-- =============================================================================
-- Guest stay app (December 2026): private stay links, service requests, feedback and
-- online check-in (guest registrations). Looked up by booking id, so they get real tables.
--
-- Additive and safe to run more than once. Like the rest of the `pms` schema: RLS on, no
-- policies (the API roles get nothing; the server connects directly with DATABASE_URL).
-- Booking ids are plain text with no foreign key, like the other pms tables (bookings
-- are never hard-deleted).
-- =============================================================================

create schema if not exists pms;

-- ----------------------------------------------------------------------------
-- Stay links: https://<site>/s/<token>. Only a SHA-256 hash of the token is stored.
-- At most one active (not revoked) link per booking.
-- ----------------------------------------------------------------------------
create table if not exists pms.stay_links (
  id               text primary key,
  booking_id       text not null,
  token_hash       text not null unique,
  created_by       text not null,
  created_by_name  text,
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  revoked_at       timestamptz,
  revoked_by       text,
  last_used_at     timestamptz
);
create index if not exists stay_links_booking_idx on pms.stay_links (booking_id, created_at desc);
create unique index if not exists stay_links_one_active_idx on pms.stay_links (booking_id) where revoked_at is null;

-- ----------------------------------------------------------------------------
-- Service requests (housekeeping, maintenance, front desk). Free: never a folio charge.
-- ----------------------------------------------------------------------------
create table if not exists pms.service_requests (
  id               text primary key,
  booking_id       text not null,
  room_number      integer,
  request_type     text not null,
  label            text not null,
  group_key        text not null,
  scheduled_for    text not null default 'now',
  note             text,
  status           text not null default 'received'
                   check (status in ('received', 'in_progress', 'done', 'declined')),
  decline_reason   text,
  created_by       text not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  updated_by       text,
  updated_by_name  text
);
create index if not exists service_requests_booking_idx on pms.service_requests (booking_id, created_at desc);
create index if not exists service_requests_open_idx on pms.service_requests (status, created_at desc);

-- ----------------------------------------------------------------------------
-- Guest feedback: one per booking, editable by the guest.
-- ----------------------------------------------------------------------------
create table if not exists pms.guest_feedback (
  booking_id   text primary key,
  rating       smallint not null check (rating between 1 and 5),
  comment      text,
  created_by   text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists guest_feedback_updated_idx on pms.guest_feedback (updated_at desc);

-- ----------------------------------------------------------------------------
-- Online check-in: one card per guest of the booking (slot 1 = lead guest).
-- ID images live in pms.files (private bucket); data holds the details, including the full
-- ID numbers, which every guest and staff response masks except the authorised document view.
-- ----------------------------------------------------------------------------
create table if not exists pms.guest_registrations (
  id             text primary key,
  booking_id     text not null,
  slot           smallint not null check (slot between 1 and 30),
  is_child       boolean not null default false,
  status         text not null default 'draft' check (status in ('draft', 'submitted', 'verified')),
  data           jsonb not null default '{}'::jsonb,
  front_file_id  text,
  back_file_id   text,
  visa_file_id   text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  submitted_at   timestamptz,
  verified_at    timestamptz,
  verified_by    text,
  unique (booking_id, slot)
);

alter table pms.stay_links          enable row level security;
alter table pms.service_requests    enable row level security;
alter table pms.guest_feedback      enable row level security;
alter table pms.guest_registrations enable row level security;
