# IOWho?

**Who owes who? IOWho? knows.**

A shared record of money between friends, family and roommates. Every loan is
one record that **both people** see: the lender and the borrower. Either side
can start it, the other side confirms it, and a payment only counts once the
person who received it says it arrived. IOWho? never moves, holds or checks money.

[Edit in StackBlitz ⚡️](https://stackblitz.com/~/github.com/BRecycledWood/IOWho-)

## Run it

```bash
npm install
npm run dev        # Expo: press w for web, i for iOS, a for Android
```

With no Supabase keys the app runs in **demo mode**. Any email and password
work, it comes with sample people and loans, and a **View as…** strip at the top
lets you switch to the other person on a loan to see and act on their side.
Demo data lives in memory and resets when the app restarts.

## Go live with Supabase

1. Create a Supabase project.
2. Run the migration in `supabase/migrations/` (SQL editor, or `supabase db push`).
3. Add a `.env` file:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=YOUR-ANON-KEY
   ```
4. Restart `npm run dev`. The demo strip disappears and real sign-up is used.

## How the two sides work

| Action | Who | Takes effect |
| --- | --- | --- |
| Add a loan | Either side | Pending until the other person accepts |
| Accept or decline | The other side | Right away; a decline note goes back to the creator |
| Log a payment | Lender | Right away (they received it) |
| Log a payment | Borrower | Waits for the lender to tap **Got it** |
| Change due date or amount | Either side | When the other side accepts |
| Forgive the rest | Lender | Right away, closes the loan |
| Flag a problem | Either side | Right away; either side marks it sorted |
| Send a reminder | Lender | Once every 3 days per loan |

The rules live in one place, `lib/ledger.ts`, used by the screens and the demo
store. The same rules are enforced on the server by the Postgres functions in
the migration. Row-level security means people can only read loans they're on,
and there are no direct write policies: every change goes through a function
that checks who is calling.

## Project layout

```
app/                 Screens (Expo Router)
  (tabs)/            Home, Loans, People, Activity
  loan/[id].tsx      Loan detail: actions for your side
  loan/new.tsx       New loan + invite link
  invite/[token].tsx Invite preview, works signed out
  person/[key].tsx   Net with one person, both directions
  settings.tsx       Profile, pay handles, demo controls
components/          Shared UI
lib/ledger.ts        The rules: balances, status, permissions, "Needs you"
lib/store.tsx        App state and actions
lib/repo/            demo.ts (in-memory) and live.ts (Supabase)
supabase/migrations/ Schema, row-level security, server functions
supabase/tests/      SQL tests for both sides
tests/               Rules and flow tests
```

## Checks

```bash
npm run typecheck   # TypeScript
npm test            # rules + both-sides flows through the demo store
npm run test:db     # runs the migration and SQL tests on a local Postgres (needs psql)
```
