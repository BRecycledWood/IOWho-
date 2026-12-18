-- Two-sided loan flows against the real migration, acting as each person.
-- Run with: npm run test:db   (needs a local Postgres; see README)
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned

\set brad '''aaaaaaaa-0000-0000-0000-000000000001'''
\set sam  '''bbbbbbbb-0000-0000-0000-000000000002'''
\set eve  '''cccccccc-0000-0000-0000-000000000003'''

insert into auth.users (id, email, raw_user_meta_data) values
  (:brad, 'Brad@Example.com', '{"full_name":"Brad Kerwood"}'),
  (:sam,  'sam@example.com',  '{"full_name":"Sam Rivera"}'),
  (:eve,  'eve@example.com',  '{}');

select assert_ok((select count(*) = 3 from public.profiles), 'signup trigger creates profiles');
select assert_ok((select email = 'brad@example.com' from public.profiles where id = :brad), 'emails stored lower-case');

set role authenticated;

-- ---------------------------------------------------------------- Brad lends to someone new by link
select set_config('request.jwt.claim.sub', :brad, false) as _who \gset
select r->>'loan_id' as loan1, r->>'invite_token' as tok1
from (select public.create_loan('lender', 'Sam R', 5000, current_date - 10, current_date + 20, 'Pizza night') r) s \gset
select assert_ok(:'tok1' <> '', 'invite token created for an unknown person');
select expect_error(format('select public.accept_invite(%L)', :'tok1'), 'your own invite');
select expect_error($q$insert into public.loans (created_by, creator_role, lender_id, counterparty_name, amount_cents, start_date)
                     values ('aaaaaaaa-0000-0000-0000-000000000001', 'lender', 'aaaaaaaa-0000-0000-0000-000000000001', 'x', 1, current_date)$q$,
                    'row-level security');
-- RLS has no update policy, so this matches zero rows instead of erroring.
update public.loans set amount_cents = 1 where id = :'loan1';
select assert_ok((select amount_cents = 5000 from public.loans where id = :'loan1'), 'direct writes are blocked');

-- ---------------------------------------------------------------- Sam previews and accepts
select set_config('request.jwt.claim.sub', :sam, false) as _who \gset
select assert_ok((select count(*) = 0 from public.loans), 'Sam sees nothing before accepting');
select assert_ok((public.get_invite(:'tok1')->>'your_role') = 'borrower', 'preview says Sam would be the borrower');
select assert_ok((public.get_invite(:'tok1')->>'from_name') = 'Brad', 'preview shows first name only');
select assert_ok(public.accept_invite(:'tok1') = :'loan1'::uuid, 'Sam accepts');
select assert_ok((select agreement = 'accepted' and borrower_id = :sam from public.loans where id = :'loan1'), 'loan is accepted with Sam as borrower');

-- ---------------------------------------------------------------- Eve can't see or touch it
select set_config('request.jwt.claim.sub', :eve, false) as _who \gset
select assert_ok((select count(*) = 0 from public.loans), 'Eve cannot read the loan');
select assert_ok((select count(*) = 0 from public.activity), 'Eve cannot read its activity');
select expect_error(format('select public.accept_invite(%L)', :'tok1'), 'isn’t valid anymore');
select expect_error(format('select public.log_payment(%L, 100, current_date)', :'loan1'), 'not on it');
select assert_ok((select count(*) = 1 from public.profiles), 'Eve only sees her own profile');

-- ---------------------------------------------------------------- Borrower payment waits for lender
select set_config('request.jwt.claim.sub', :sam, false) as _who \gset
select public.log_payment(:'loan1', 2000, current_date, 'venmo', 'half') as pay1 \gset
select assert_ok((select status = 'pending' from public.payments where id = :'pay1'), 'borrower-logged payment is pending');
select expect_error(format('select public.respond_payment(%L, true)', :'pay1'), 'received the money');
select expect_error(format('select public.log_payment(%L, 3001, current_date)', :'loan1'), 'more than what’s left');
select expect_error(format('select public.forgive_rest(%L)', :'loan1'), 'Only the lender');
select expect_error(format('select public.send_nudge(%L, ''friendly'', ''hi'')', :'loan1'), 'Only the lender');
select assert_ok((select count(*) = 2 from public.profiles), 'Sam sees himself and Brad');

select set_config('request.jwt.claim.sub', :brad, false) as _who \gset
select public.respond_payment(:'pay1', true);
select assert_ok((select sum(amount_cents) = 2000 from public.payments where loan_id = :'loan1' and status = 'confirmed'), 'payment confirmed by lender');
select public.log_payment(:'loan1', 500, current_date, 'cash') as pay2 \gset
select assert_ok((select status = 'confirmed' from public.payments where id = :'pay2'), 'lender-logged payment counts right away');

-- ---------------------------------------------------------------- Requests: only the other side answers
select set_config('request.jwt.claim.sub', :sam, false) as _who \gset
select public.propose_change(:'loan1', 'due_date', current_date + 40, null, 'Payday is late') as prop1 \gset
select expect_error(format('select public.respond_proposal(%L, true)', :'prop1'), 'your own request');
select expect_error(format('select public.propose_change(%L, ''amount'', null, 4000)', :'loan1'), 'already a request');
select set_config('request.jwt.claim.sub', :brad, false) as _who \gset
select public.respond_proposal(:'prop1', true);
select assert_ok((select due_date = current_date + 40 from public.loans where id = :'loan1'), 'accepted request moves the due date');
select expect_error(format('select public.propose_change(%L, ''amount'', null, 2000)', :'loan1'), 'can’t go below');

-- ---------------------------------------------------------------- Nudges: 3-day limit
select public.send_nudge(:'loan1', 'playful', 'Knock knock Sam');
select expect_error(format('select public.send_nudge(%L, ''friendly'', ''again'')', :'loan1'), 'next reminder');

-- ---------------------------------------------------------------- Disputes
select set_config('request.jwt.claim.sub', :sam, false) as _who \gset
select expect_error(format('select public.set_dispute(%L, true, ''  '')', :'loan1'), 'Say what');
select public.set_dispute(:'loan1', true, 'I paid $5 more');
select set_config('request.jwt.claim.sub', :brad, false) as _who \gset
select public.set_dispute(:'loan1', false);
select assert_ok((select not disputed from public.loans where id = :'loan1'), 'either side can resolve a dispute');

-- ---------------------------------------------------------------- Forgive closes it
select public.forgive_rest(:'loan1');
select assert_ok((select forgiven_cents = 2500 from public.loans where id = :'loan1'), 'lender forgives the remaining $25');
select expect_error(format('select public.forgive_rest(%L)', :'loan1'), 'Nothing is left');

-- ---------------------------------------------------------------- Linked by email, decline, resend, accept
select r->>'loan_id' as loan2, coalesce(r->>'invite_token', '') as tok2
from (select public.create_loan('borrower', 'Sam', 1500, current_date, null, 'Cab', 'SAM@example.com') r) s \gset
select assert_ok(:'tok2' = '', 'known email links Sam directly, no invite link');
select set_config('request.jwt.claim.sub', :sam, false) as _who \gset
select assert_ok((select lender_id = :sam and agreement = 'pending' from public.loans where id = :'loan2'), 'Sam is pre-seated as lender, still pending');
select expect_error(format('select public.log_payment(%L, 100, current_date)', :'loan2'), 'can’t be added');
select public.respond_loan(:'loan2', false, 'It was $20');
select set_config('request.jwt.claim.sub', :brad, false) as _who \gset
select assert_ok((select agreement = 'declined' and decline_reason = 'It was $20' from public.loans where id = :'loan2'), 'decline keeps the reason');
select assert_ok(public.resend_loan(:'loan2') is null, 'resend to a linked person needs no link');
select set_config('request.jwt.claim.sub', :sam, false) as _who \gset
select public.respond_loan(:'loan2', true);
select assert_ok((select agreement = 'accepted' from public.loans where id = :'loan2'), 'accepted after resend');

-- ---------------------------------------------------------------- Cancel before accept
select set_config('request.jwt.claim.sub', :brad, false) as _who \gset
select r->>'loan_id' as loan3, r->>'invite_token' as tok3
from (select public.create_loan('lender', 'Dylan', 900, current_date) r) s \gset
select assert_ok(public.my_invite_token(:'loan3') = :'tok3', 'creator can fetch the live invite token');
select public.cancel_loan(:'loan3');
select set_config('request.jwt.claim.sub', :eve, false) as _who \gset
select assert_ok((public.get_invite(:'tok3')->>'agreement') = 'cancelled', 'cancelled invite shows as cancelled');
select expect_error(format('select public.accept_invite(%L)', :'tok3'), 'isn’t valid anymore');

-- ---------------------------------------------------------------- Shared timeline
select set_config('request.jwt.claim.sub', :sam, false) as _who \gset
select assert_ok((select count(*) >= 10 from public.activity where loan_id = :'loan1'), 'both sides share one activity timeline');

reset role;
select assert_ok((select count(*) = 0 from public.loan_invites i join public.loans l on l.id = i.loan_id where l.agreement = 'accepted' and i.used_at is null), 'no live invites left on accepted loans');
select 'ALL DATABASE TESTS PASSED';
