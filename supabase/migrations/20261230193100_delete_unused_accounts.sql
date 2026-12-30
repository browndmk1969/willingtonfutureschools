-- Each night, delete accounts nobody has used for 18 months, as the privacy notice says,
-- and email addresses that were typed in but never confirmed with a code.
select cron.unschedule('delete-unused-family-lists');
select cron.schedule('delete-unused-accounts', '17 3 * * *', $$
    delete from auth.users u using public.parents p
        where p.user_id = u.id and p.last_used < current_date - interval '18 months';
    delete from auth.users
        where email_confirmed_at is null and created_at < now() - interval '2 days';
$$);
