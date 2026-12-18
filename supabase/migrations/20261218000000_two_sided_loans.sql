/*
  IOWho? — two-sided loans

  One loan row is shared by lender and borrower. The creator fills their own
  seat; the other seat is filled when the other person accepts (by invite link,
  or directly when the creator typed an email that belongs to a member).

  Rules (same as lib/ledger.ts):
    - Whoever RECEIVED the money confirms it: lender-logged payments count at
      once; borrower-logged payments wait for the lender.
    - Changes that cost you are immediate (lender forgives the rest); changes
      that help you need the other side (due date, amount).
    - Nobody answers their own request; one open request per loan.
    - Lenders may nudge once every 3 days.

  Security: row-level security lets people read only loans they're on. There
  are NO insert/update/delete policies on loan data — every write goes through
  the SECURITY DEFINER functions below, which check the caller's role.

  Replaces the unused starter schema from 20250408140558_bronze_gate.sql.
*/

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type public.loan_role as enum ('lender', 'borrower');
create type public.agreement_state as enum ('pending', 'accepted', 'declined', 'cancelled');
create type public.payment_state as enum ('pending', 'confirmed', 'rejected');
create type public.proposal_kind as enum ('due_date', 'amount');
create type public.proposal_state as enum ('open', 'accepted', 'declined', 'withdrawn');
create type public.reminder_tone as enum ('friendly', 'direct', 'playful');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text,
  phone text,
  venmo text,
  cashapp text,
  paypal text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.loans (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles (id),
  creator_role public.loan_role not null,
  lender_id uuid references public.profiles (id),
  borrower_id uuid references public.profiles (id),
  counterparty_name text not null check (length(trim(counterparty_name)) between 1 and 120),
  counterparty_contact text check (counterparty_contact is null or length(counterparty_contact) <= 200),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  start_date date not null,
  due_date date,
  description text check (description is null or length(description) <= 200),
  agreement public.agreement_state not null default 'pending',
  decline_reason text check (decline_reason is null or length(decline_reason) <= 300),
  forgiven_cents bigint not null default 0 check (forgiven_cents >= 0),
  disputed boolean not null default false,
  dispute_reason text check (dispute_reason is null or length(dispute_reason) <= 300),
  disputed_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_in_own_seat check (
    (creator_role = 'lender' and lender_id = created_by)
    or (creator_role = 'borrower' and borrower_id = created_by)
  ),
  constraint two_different_people check (lender_id is distinct from borrower_id or lender_id is null),
  constraint due_after_start check (due_date is null or due_date >= start_date),
  constraint forgiven_within_amount check (forgiven_cents <= amount_cents)
);

create index loans_lender_idx on public.loans (lender_id);
create index loans_borrower_idx on public.loans (borrower_id);
create index loans_creator_idx on public.loans (created_by);

create table public.loan_invites (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete cascade,
  token text not null unique default encode(gen_random_bytes(15), 'hex'),
  created_by uuid not null references public.profiles (id),
  expires_at timestamptz not null default now() + interval '14 days',
  used_at timestamptz,
  used_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create index loan_invites_loan_idx on public.loan_invites (loan_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),
  paid_on date not null,
  method text check (method is null or method in ('cash','bank-transfer','venmo','cash-app','zelle','paypal','check','other')),
  note text check (note is null or length(note) <= 200),
  logged_by uuid not null references public.profiles (id),
  status public.payment_state not null,
  responded_by uuid references public.profiles (id),
  responded_at timestamptz,
  reject_reason text check (reject_reason is null or length(reject_reason) <= 300),
  created_at timestamptz not null default now()
);

create index payments_loan_idx on public.payments (loan_id);

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete cascade,
  kind public.proposal_kind not null,
  new_due_date date,
  new_amount_cents bigint check (new_amount_cents is null or new_amount_cents > 0),
  message text check (message is null or length(message) <= 300),
  proposed_by uuid not null references public.profiles (id),
  status public.proposal_state not null default 'open',
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint proposal_has_value check (
    (kind = 'due_date' and new_due_date is not null) or (kind = 'amount' and new_amount_cents is not null)
  )
);

create unique index proposals_one_open_per_loan on public.proposals (loan_id) where status = 'open';

create table public.nudges (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete cascade,
  sent_by uuid not null references public.profiles (id),
  tone public.reminder_tone not null,
  message text not null check (length(message) between 1 and 500),
  created_at timestamptz not null default now()
);

create index nudges_loan_idx on public.nudges (loan_id, created_at desc);

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete cascade,
  actor_id uuid not null references public.profiles (id),
  kind text not null,
  detail text not null,
  amount_cents bigint,
  created_at timestamptz not null default now()
);

create index activity_loan_idx on public.activity (loan_id, created_at desc);

-- ---------------------------------------------------------------------------
-- New users get a profile
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)),
    lower(new.email)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Helpers (not callable by clients)
-- ---------------------------------------------------------------------------

create or replace function public.is_party(p_loan_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.loans l
    where l.id = p_loan_id
      and auth.uid() in (l.lender_id, l.borrower_id, l.created_by)
  );
$$;

create or replace function public._uid()
returns uuid
language plpgsql
stable
as $$
declare
  v uuid := auth.uid();
begin
  if v is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  return v;
end;
$$;

create or replace function public._role(l public.loans, p_uid uuid)
returns public.loan_role
language sql
immutable
as $$
  select case
    when l.lender_id = p_uid then 'lender'::public.loan_role
    when l.borrower_id = p_uid then 'borrower'::public.loan_role
    when l.created_by = p_uid then l.creator_role
    else null
  end;
$$;

create or replace function public._money(p_cents bigint)
returns text
language sql
immutable
as $$
  select to_char(p_cents / 100.0, 'FM$999,999,990.00');
$$;

-- confirmed, pending, outstanding (amount - confirmed - forgiven), room (outstanding - pending)
create or replace function public._balances(l public.loans, out confirmed bigint, out pending bigint, out outstanding bigint, out room bigint)
language sql
stable
as $$
  with s as (
    select
      coalesce(sum(amount_cents) filter (where status = 'confirmed'), 0)::bigint as c,
      coalesce(sum(amount_cents) filter (where status = 'pending'), 0)::bigint as p
    from public.payments where loan_id = l.id
  )
  select s.c, s.p,
         greatest(0, l.amount_cents - s.c - l.forgiven_cents)::bigint,
         greatest(0, l.amount_cents - s.c - l.forgiven_cents - s.p)::bigint
  from s;
$$;

create or replace function public._log(p_loan uuid, p_actor uuid, p_kind text, p_detail text, p_amount bigint default null)
returns void
language sql
as $$
  insert into public.activity (loan_id, actor_id, kind, detail, amount_cents)
  values (p_loan, p_actor, p_kind, p_detail, p_amount);
$$;

-- Lock and return a loan the caller is on; error otherwise.
create or replace function public._my_loan(p_loan_id uuid, p_uid uuid)
returns public.loans
language plpgsql
as $$
declare
  l public.loans;
begin
  select * into l from public.loans where id = p_loan_id for update;
  if not found or public._role(l, p_uid) is null then
    raise exception 'That loan doesn’t exist or you’re not on it.' using errcode = '42501';
  end if;
  return l;
end;
$$;

-- ---------------------------------------------------------------------------
-- Client functions
-- ---------------------------------------------------------------------------

create or replace function public.create_loan(
  p_my_role public.loan_role,
  p_counterparty_name text,
  p_amount_cents bigint,
  p_start_date date,
  p_due_date date default null,
  p_description text default null,
  p_counterparty_contact text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  v_other uuid;
  v_loan public.loans;
  v_token text;
  v_contact text := nullif(lower(trim(p_counterparty_contact)), '');
begin
  if v_contact is not null then
    select id into v_other from public.profiles where email = v_contact and id <> v_uid limit 1;
  end if;

  insert into public.loans (created_by, creator_role, lender_id, borrower_id, counterparty_name, counterparty_contact,
                            amount_cents, start_date, due_date, description)
  values (
    v_uid, p_my_role,
    case when p_my_role = 'lender' then v_uid else v_other end,
    case when p_my_role = 'borrower' then v_uid else v_other end,
    trim(p_counterparty_name), v_contact, p_amount_cents, p_start_date, p_due_date, nullif(trim(p_description), '')
  )
  returning * into v_loan;

  if v_other is null then
    insert into public.loan_invites (loan_id, created_by) values (v_loan.id, v_uid) returning token into v_token;
  end if;

  perform public._log(v_loan.id, v_uid, 'loan_created',
    'added a ' || public._money(p_amount_cents) || ' loan' || case when v_token is not null then ' and sent an invite' else '' end,
    p_amount_cents);

  return jsonb_build_object('loan_id', v_loan.id, 'invite_token', v_token);
end;
$$;

-- Safe preview for an invite link; works before sign-in.
create or replace function public.get_invite(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  i public.loan_invites;
  l public.loans;
  b record;
  v_from text;
begin
  select * into i from public.loan_invites where token = p_token;
  if not found then return null; end if;
  select * into l from public.loans where id = i.loan_id;
  select * into b from public._balances(l);
  select split_part(full_name, ' ', 1) into v_from from public.profiles where id = l.created_by;
  return jsonb_build_object(
    'token', i.token,
    'loan_id', l.id,
    'from_name', coalesce(nullif(v_from, ''), 'Someone'),
    'your_role', case when l.creator_role = 'lender' then 'borrower' else 'lender' end,
    'amount_cents', l.amount_cents,
    'start_date', l.start_date,
    'due_date', l.due_date,
    'description', l.description,
    'agreement', case when i.used_at is not null or i.expires_at < now() then 'cancelled' else l.agreement::text end,
    'confirmed_paid_cents', b.confirmed
  );
end;
$$;

create or replace function public._claim_invite(p_token text, p_uid uuid)
returns public.loans
language plpgsql
as $$
declare
  i public.loan_invites;
  l public.loans;
  v_seat public.loan_role;
begin
  select * into i from public.loan_invites where token = p_token for update;
  if not found or i.used_at is not null or i.expires_at < now() then
    raise exception 'This invite link isn’t valid anymore.' using errcode = 'P0001';
  end if;
  select * into l from public.loans where id = i.loan_id for update;
  if l.agreement <> 'pending' then
    raise exception 'This invite has already been answered.' using errcode = 'P0001';
  end if;
  if l.created_by = p_uid then
    raise exception 'This is your own invite. Share it with the other person.' using errcode = 'P0001';
  end if;
  v_seat := case when l.creator_role = 'lender' then 'borrower' else 'lender' end;
  if (v_seat = 'lender' and l.lender_id is not null and l.lender_id <> p_uid)
     or (v_seat = 'borrower' and l.borrower_id is not null and l.borrower_id <> p_uid) then
    raise exception 'Someone else already joined this loan.' using errcode = 'P0001';
  end if;
  update public.loan_invites set used_at = now(), used_by = p_uid where id = i.id;
  return l;
end;
$$;

create or replace function public.accept_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  l public.loans;
begin
  l := public._claim_invite(p_token, v_uid);
  update public.loans set
    lender_id = case when creator_role = 'borrower' then v_uid else lender_id end,
    borrower_id = case when creator_role = 'lender' then v_uid else borrower_id end,
    agreement = 'accepted',
    updated_at = now()
  where id = l.id;
  perform public._log(l.id, v_uid, 'loan_accepted', 'accepted the loan');
  return l.id;
end;
$$;

create or replace function public.decline_invite(p_token text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  l public.loans;
  v_reason text := nullif(trim(p_reason), '');
begin
  l := public._claim_invite(p_token, v_uid);
  update public.loans set agreement = 'declined', decline_reason = v_reason, updated_at = now() where id = l.id;
  perform public._log(l.id, v_uid, 'loan_declined',
    case when v_reason is null then 'declined the loan' else 'declined: “' || v_reason || '”' end);
end;
$$;

-- For loans where the creator linked a member directly (no invite link).
create or replace function public.respond_loan(p_loan_id uuid, p_accept boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  l public.loans := public._my_loan(p_loan_id, v_uid);
  v_reason text := nullif(trim(p_reason), '');
begin
  if l.agreement <> 'pending' or l.created_by = v_uid then
    raise exception 'There’s nothing to answer on this loan.' using errcode = 'P0001';
  end if;
  update public.loan_invites set used_at = now(), used_by = v_uid where loan_id = l.id and used_at is null;
  if p_accept then
    update public.loans set agreement = 'accepted', updated_at = now() where id = l.id;
    perform public._log(l.id, v_uid, 'loan_accepted', 'accepted the loan');
  else
    update public.loans set agreement = 'declined', decline_reason = v_reason, updated_at = now() where id = l.id;
    perform public._log(l.id, v_uid, 'loan_declined',
      case when v_reason is null then 'declined the loan' else 'declined: “' || v_reason || '”' end);
  end if;
end;
$$;

create or replace function public.cancel_loan(p_loan_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  l public.loans := public._my_loan(p_loan_id, v_uid);
begin
  if l.created_by <> v_uid or l.agreement <> 'pending' then
    raise exception 'Only the person who added a loan can withdraw it, and only before it’s accepted.' using errcode = 'P0001';
  end if;
  update public.loans set agreement = 'cancelled', updated_at = now() where id = l.id;
  update public.loan_invites set expires_at = now() where loan_id = l.id and used_at is null;
  perform public._log(l.id, v_uid, 'loan_cancelled', 'withdrew the loan');
end;
$$;

create or replace function public.resend_loan(p_loan_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  l public.loans := public._my_loan(p_loan_id, v_uid);
  v_token text;
  v_linked uuid;
begin
  if l.created_by <> v_uid or l.agreement <> 'declined' then
    raise exception 'Only a declined loan you added can be sent again.' using errcode = 'P0001';
  end if;
  v_linked := case when l.creator_role = 'lender' then l.borrower_id else l.lender_id end;
  update public.loans set agreement = 'pending', decline_reason = null, updated_at = now() where id = l.id;
  if v_linked is null then
    insert into public.loan_invites (loan_id, created_by) values (l.id, v_uid) returning token into v_token;
  end if;
  perform public._log(l.id, v_uid, 'loan_created', 'sent the loan again');
  return v_token;
end;
$$;

-- Latest live invite token for a loan you created (so you can share it again).
create or replace function public.my_invite_token(p_loan_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select i.token from public.loan_invites i
  join public.loans l on l.id = i.loan_id
  where i.loan_id = p_loan_id and l.created_by = auth.uid()
    and i.used_at is null and i.expires_at > now() and l.agreement = 'pending'
  order by i.created_at desc limit 1;
$$;

create or replace function public.log_payment(
  p_loan_id uuid,
  p_amount_cents bigint,
  p_paid_on date,
  p_method text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  l public.loans := public._my_loan(p_loan_id, v_uid);
  v_role public.loan_role := public._role(l, v_uid);
  b record;
  v_status public.payment_state;
  v_id uuid;
begin
  if not (l.agreement = 'accepted' or (l.agreement = 'pending' and l.created_by = v_uid)) then
    raise exception 'Payments can’t be added to this loan.' using errcode = 'P0001';
  end if;
  select * into b from public._balances(l);
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter an amount above $0.' using errcode = 'P0001';
  end if;
  if p_amount_cents > b.room then
    raise exception 'That’s more than what’s left (%).', public._money(b.room) using errcode = 'P0001';
  end if;
  v_status := case when v_role = 'lender' then 'confirmed' else 'pending' end;
  insert into public.payments (loan_id, amount_cents, paid_on, method, note, logged_by, status)
  values (l.id, p_amount_cents, p_paid_on, p_method, nullif(trim(p_note), ''), v_uid, v_status)
  returning id into v_id;
  update public.loans set updated_at = now() where id = l.id;
  perform public._log(l.id, v_uid, 'payment_logged',
    case when v_status = 'confirmed'
      then 'recorded receiving ' || public._money(p_amount_cents)
      else 'reported paying ' || public._money(p_amount_cents) end,
    p_amount_cents);
  return v_id;
end;
$$;

create or replace function public.respond_payment(p_payment_id uuid, p_confirm boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  p public.payments;
  l public.loans;
  v_reason text := nullif(trim(p_reason), '');
begin
  select * into p from public.payments where id = p_payment_id for update;
  if not found then raise exception 'That payment doesn’t exist.' using errcode = 'P0001'; end if;
  l := public._my_loan(p.loan_id, v_uid);
  if public._role(l, v_uid) <> 'lender' then
    raise exception 'Only the person who received the money can confirm it.' using errcode = '42501';
  end if;
  if p.logged_by = v_uid then
    raise exception 'You can’t confirm your own entry.' using errcode = 'P0001';
  end if;
  if p.status <> 'pending' then
    raise exception 'This payment has already been answered.' using errcode = 'P0001';
  end if;
  update public.payments set
    status = case when p_confirm then 'confirmed'::public.payment_state else 'rejected'::public.payment_state end,
    responded_by = v_uid, responded_at = now(),
    reject_reason = case when p_confirm then null else v_reason end
  where id = p.id;
  update public.loans set updated_at = now() where id = l.id;
  perform public._log(l.id, v_uid,
    case when p_confirm then 'payment_confirmed' else 'payment_rejected' end,
    case when p_confirm then 'confirmed the ' || public._money(p.amount_cents) || ' payment'
         else 'didn’t receive the ' || public._money(p.amount_cents) || ' payment'
              || coalesce(': “' || v_reason || '”', '') end,
    p.amount_cents);
end;
$$;

create or replace function public.propose_change(
  p_loan_id uuid,
  p_kind public.proposal_kind,
  p_new_due_date date default null,
  p_new_amount_cents bigint default null,
  p_message text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  l public.loans := public._my_loan(p_loan_id, v_uid);
  b record;
  v_id uuid;
begin
  select * into b from public._balances(l);
  if l.agreement <> 'accepted' or b.outstanding = 0 then
    raise exception 'This loan can’t be changed right now.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.proposals where loan_id = l.id and status = 'open') then
    raise exception 'There’s already a request waiting on this loan.' using errcode = 'P0001';
  end if;
  if p_kind = 'due_date' and (p_new_due_date is null or p_new_due_date < l.start_date) then
    raise exception 'The due date can’t be before the start date.' using errcode = 'P0001';
  end if;
  if p_kind = 'amount' and (p_new_amount_cents is null or p_new_amount_cents < b.confirmed + b.pending + l.forgiven_cents) then
    raise exception 'The amount can’t go below what’s already been paid or logged (%).',
      public._money(b.confirmed + b.pending + l.forgiven_cents) using errcode = 'P0001';
  end if;
  insert into public.proposals (loan_id, kind, new_due_date, new_amount_cents, message, proposed_by)
  values (l.id, p_kind,
          case when p_kind = 'due_date' then p_new_due_date end,
          case when p_kind = 'amount' then p_new_amount_cents end,
          nullif(trim(p_message), ''), v_uid)
  returning id into v_id;
  update public.loans set updated_at = now() where id = l.id;
  perform public._log(l.id, v_uid, 'proposal_made',
    case when p_kind = 'due_date' then 'asked to move the due date to ' || to_char(p_new_due_date, 'Mon FMDD')
         else 'asked to change the amount to ' || public._money(p_new_amount_cents) end);
  return v_id;
end;
$$;

create or replace function public.respond_proposal(p_proposal_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  p public.proposals;
  l public.loans;
  b record;
begin
  select * into p from public.proposals where id = p_proposal_id for update;
  if not found then raise exception 'That request doesn’t exist.' using errcode = 'P0001'; end if;
  l := public._my_loan(p.loan_id, v_uid);
  if p.status <> 'open' then raise exception 'This request has already been answered.' using errcode = 'P0001'; end if;
  if p.proposed_by = v_uid then raise exception 'You can’t answer your own request.' using errcode = 'P0001'; end if;
  if p_accept then
    if p.kind = 'amount' then
      select * into b from public._balances(l);
      if p.new_amount_cents < b.confirmed + b.pending + l.forgiven_cents then
        raise exception 'Payments logged since this request make the new amount too low. Decline it and ask again.' using errcode = 'P0001';
      end if;
      update public.loans set amount_cents = p.new_amount_cents, updated_at = now() where id = l.id;
    else
      update public.loans set due_date = p.new_due_date, updated_at = now() where id = l.id;
    end if;
  else
    update public.loans set updated_at = now() where id = l.id;
  end if;
  update public.proposals set status = case when p_accept then 'accepted'::public.proposal_state else 'declined'::public.proposal_state end,
                              responded_at = now()
  where id = p.id;
  perform public._log(l.id, v_uid, case when p_accept then 'proposal_accepted' else 'proposal_declined' end,
    case when p_accept then 'accepted the change' else 'declined the change' end);
end;
$$;

create or replace function public.withdraw_proposal(p_proposal_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  p public.proposals;
begin
  select * into p from public.proposals where id = p_proposal_id for update;
  if not found or p.proposed_by <> v_uid or p.status <> 'open' then
    raise exception 'You can only withdraw your own open request.' using errcode = 'P0001';
  end if;
  update public.proposals set status = 'withdrawn', responded_at = now() where id = p.id;
  update public.loans set updated_at = now() where id = p.loan_id;
  perform public._log(p.loan_id, v_uid, 'proposal_withdrawn', 'withdrew a request');
end;
$$;

create or replace function public.forgive_rest(p_loan_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  l public.loans := public._my_loan(p_loan_id, v_uid);
  b record;
begin
  if public._role(l, v_uid) <> 'lender' or l.agreement <> 'accepted' then
    raise exception 'Only the lender can forgive what’s left.' using errcode = '42501';
  end if;
  select * into b from public._balances(l);
  if b.pending > 0 then
    raise exception 'Confirm or reject the waiting payment first.' using errcode = 'P0001';
  end if;
  if b.outstanding = 0 then
    raise exception 'Nothing is left to forgive.' using errcode = 'P0001';
  end if;
  update public.loans set forgiven_cents = forgiven_cents + b.outstanding, updated_at = now() where id = l.id;
  update public.proposals set status = 'withdrawn', responded_at = now() where loan_id = l.id and status = 'open';
  perform public._log(l.id, v_uid, 'forgiven', 'forgave the remaining ' || public._money(b.outstanding), b.outstanding);
end;
$$;

create or replace function public.set_dispute(p_loan_id uuid, p_disputed boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  l public.loans := public._my_loan(p_loan_id, v_uid);
  v_reason text := nullif(trim(p_reason), '');
begin
  if p_disputed then
    if l.agreement <> 'accepted' or l.disputed then
      raise exception 'This loan can’t be flagged right now.' using errcode = 'P0001';
    end if;
    if v_reason is null then
      raise exception 'Say what doesn’t look right so the other person can fix it.' using errcode = 'P0001';
    end if;
    update public.loans set disputed = true, disputed_by = v_uid, dispute_reason = v_reason, updated_at = now() where id = l.id;
    perform public._log(l.id, v_uid, 'dispute_opened', 'flagged a problem: “' || v_reason || '”');
  else
    if not l.disputed then
      raise exception 'There’s no problem flagged on this loan.' using errcode = 'P0001';
    end if;
    update public.loans set disputed = false, disputed_by = null, dispute_reason = null, updated_at = now() where id = l.id;
    perform public._log(l.id, v_uid, 'dispute_resolved', 'marked the problem as sorted');
  end if;
end;
$$;

create or replace function public.send_nudge(p_loan_id uuid, p_tone public.reminder_tone, p_message text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._uid();
  l public.loans := public._my_loan(p_loan_id, v_uid);
  b record;
  v_last timestamptz;
begin
  if public._role(l, v_uid) <> 'lender' or l.agreement <> 'accepted' then
    raise exception 'Only the lender can send reminders on an open loan.' using errcode = '42501';
  end if;
  select * into b from public._balances(l);
  if b.outstanding = 0 then
    raise exception 'Nothing is owed on this loan.' using errcode = 'P0001';
  end if;
  select max(created_at) into v_last from public.nudges where loan_id = l.id and sent_by = v_uid;
  if v_last is not null and v_last > now() - interval '3 days' then
    raise exception 'You can send the next reminder on %.', to_char(v_last + interval '3 days', 'Mon FMDD') using errcode = 'P0001';
  end if;
  insert into public.nudges (loan_id, sent_by, tone, message) values (l.id, v_uid, p_tone, trim(p_message));
  perform public._log(l.id, v_uid, 'nudge_sent', 'sent a ' || p_tone::text || ' reminder');
end;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security: read only what you're on; write only through functions
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.loans enable row level security;
alter table public.loan_invites enable row level security;
alter table public.payments enable row level security;
alter table public.proposals enable row level security;
alter table public.nudges enable row level security;
alter table public.activity enable row level security;

create policy "profiles: self and people you share a loan with" on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1 from public.loans l
      where profiles.id in (l.lender_id, l.borrower_id, l.created_by)
        and auth.uid() in (l.lender_id, l.borrower_id, l.created_by)
    )
  );

create policy "profiles: edit your own" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy "loans: parties read" on public.loans
  for select to authenticated using (auth.uid() in (lender_id, borrower_id, created_by));

create policy "payments: parties read" on public.payments
  for select to authenticated using (public.is_party(loan_id));

create policy "proposals: parties read" on public.proposals
  for select to authenticated using (public.is_party(loan_id));

create policy "nudges: parties read" on public.nudges
  for select to authenticated using (public.is_party(loan_id));

create policy "activity: parties read" on public.activity
  for select to authenticated using (public.is_party(loan_id));

-- loan_invites: no policies → unreadable directly; use get_invite / my_invite_token.

-- Column-level guard: people may only edit these profile fields.
revoke update on public.profiles from authenticated, anon;
grant update (full_name, phone, venmo, cashapp, paypal, updated_at) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Function grants
-- ---------------------------------------------------------------------------

revoke all on function
  public.handle_new_user(), public.is_party(uuid), public._uid(), public._role(public.loans, uuid),
  public._money(bigint), public._balances(public.loans), public._log(uuid, uuid, text, text, bigint),
  public._my_loan(uuid, uuid), public._claim_invite(text, uuid)
from public, anon, authenticated;

-- is_party is used inside RLS policies, which run as the querying role.
grant execute on function public.is_party(uuid) to authenticated;

revoke all on function
  public.create_loan(public.loan_role, text, bigint, date, date, text, text),
  public.get_invite(text),
  public.accept_invite(text),
  public.decline_invite(text, text),
  public.respond_loan(uuid, boolean, text),
  public.cancel_loan(uuid),
  public.resend_loan(uuid),
  public.my_invite_token(uuid),
  public.log_payment(uuid, bigint, date, text, text),
  public.respond_payment(uuid, boolean, text),
  public.propose_change(uuid, public.proposal_kind, date, bigint, text),
  public.respond_proposal(uuid, boolean),
  public.withdraw_proposal(uuid),
  public.forgive_rest(uuid),
  public.set_dispute(uuid, boolean, text),
  public.send_nudge(uuid, public.reminder_tone, text)
from public, anon;

grant execute on function
  public.create_loan(public.loan_role, text, bigint, date, date, text, text),
  public.get_invite(text),
  public.accept_invite(text),
  public.decline_invite(text, text),
  public.respond_loan(uuid, boolean, text),
  public.cancel_loan(uuid),
  public.resend_loan(uuid),
  public.my_invite_token(uuid),
  public.log_payment(uuid, bigint, date, text, text),
  public.respond_payment(uuid, boolean, text),
  public.propose_change(uuid, public.proposal_kind, date, bigint, text),
  public.respond_proposal(uuid, boolean),
  public.withdraw_proposal(uuid),
  public.forgive_rest(uuid),
  public.set_dispute(uuid, boolean, text),
  public.send_nudge(uuid, public.reminder_tone, text)
to authenticated;

-- Invite previews work before sign-in.
grant execute on function public.get_invite(text) to anon;
