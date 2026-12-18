-- Fails fast if the auth stub didn't load.
select 1 from auth.users limit 0;
select auth.uid();
