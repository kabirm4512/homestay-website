-- Back-dated bookings (admin only): soft delete, audit reasons and a database guard.
-- Additive and safe to run more than once. No existing row is changed.
--
-- 1. pms.bookings.deleted_at: an admin "delete" keeps the row. The booking is set to
--    'cancelled' (so every availability query already ignores it) and stamped here, so
--    lists and reports can leave it out.
-- 2. pms.audit_log.reason: the free-text reason an admin gives for a back-dated change.
-- 3. A trigger that refuses back-dated booking writes unless the server marked the
--    transaction as an admin's (set_config('pms.actor_role', ..., true) in
--    upsertCrmBooking). Row-level security stays exactly as it was: the API roles (anon,
--    authenticated) have no access to the pms schema at all, and staff roles live in the
--    app, not in Postgres, so this guard is the database-side check for "admin only".
--    Writes that set no role (migrations, import scripts) are not affected.

alter table pms.bookings  add column if not exists deleted_at timestamptz;
alter table pms.audit_log add column if not exists reason text;

create or replace function pms.guard_backdated_booking() returns trigger
language plpgsql
as $$
declare
  actor_role text := nullif(current_setting('pms.actor_role', true), '');
  today      date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if actor_role is null then
    return new;
  end if;

  -- A deleted booking stays deleted (a device with an old copy cannot bring it back).
  if tg_op = 'UPDATE' and old.deleted_at is not null then
    raise exception 'Booking % was deleted and cannot be changed.', old.id
      using errcode = '42501', hint = 'BOOKING_DELETED';
  end if;

  if actor_role = 'admin' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- The app saves with INSERT ... ON CONFLICT DO UPDATE, and Postgres runs BEFORE INSERT
    -- triggers even when the row already exists (the write then becomes an UPDATE, which
    -- this trigger checks again with OLD and NEW). So only a genuinely new row is refused
    -- here; otherwise a manager could not check in or out a guest who arrived yesterday.
    if new.check_in < today and not exists (select 1 from pms.bookings b where b.id = new.id) then
      raise exception 'Only an admin can enter a booking that starts before today (%).', today
        using errcode = '42501', hint = 'BACKDATED_ADMIN_ONLY';
    end if;
    return new;
  end if;

  if new.deleted_at is not null
     or (new.check_in is distinct from old.check_in and least(old.check_in, new.check_in) < today)
     or (new.check_out is distinct from old.check_out and least(old.check_out, new.check_out) < today)
     or (new.physical_room_id is distinct from old.physical_room_id and old.check_in < today) then
    raise exception 'Only an admin can change the dates or room of a past stay.'
      using errcode = '42501', hint = 'BACKDATED_ADMIN_ONLY';
  end if;
  return new;
end;
$$;

revoke all on function pms.guard_backdated_booking() from public;

drop trigger if exists bookings_backdated_guard on pms.bookings;
create trigger bookings_backdated_guard
  before insert or update on pms.bookings
  for each row execute function pms.guard_backdated_booking();

-- Unchanged: RLS stays on with no policies (re-stated here; this never widens access).
alter table pms.bookings  enable row level security;
alter table pms.audit_log enable row level security;
