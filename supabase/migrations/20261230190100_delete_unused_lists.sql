-- Lists nobody has opened for 18 months are deleted each night, as the privacy notice says.
create extension if not exists pg_cron;
select cron.schedule('delete-unused-family-lists', '17 3 * * *',
    $$delete from public.family_lists where last_used < current_date - interval '18 months'$$);
