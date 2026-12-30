-- Each parent signs in with an emailed code instead of sharing a family link.
-- Supabase Auth holds the parent's email address. These tables hold their shortlist.

drop function public.family_create(text, jsonb), public.family_open(text),
    public.family_change(text, jsonb), public.family_delete(text);
drop function private.apply_changes(bigint, jsonb), private.family_json(bigint), private.code_hash(text);
drop table public.family_schools, public.family_lists;

create table public.parents (
    user_id     uuid primary key references auth.users (id) on delete cascade,
    last_used   date not null default current_date
);
create table public.shortlist_schools (
    user_id     uuid not null references public.parents (user_id) on delete cascade,
    name        text not null check (char_length(name) between 1 and 200),
    list        text not null check (list in ('aspirational', 'realistic', 'backup')),
    url         text not null default '' check (char_length(url) <= 500),
    badges      text not null default '' check (char_length(badges) <= 1000),
    note        text not null default '' check (char_length(note) <= 4000),
    added_at    timestamptz not null default now(),
    primary key (user_id, name)
);
-- Closed to the API. The functions below are the only way in, and each one works
-- only on the signed-in parent's own list.
alter table public.parents enable row level security;
alter table public.shortlist_schools enable row level security;
revoke all on public.parents, public.shortlist_schools from anon, authenticated;

create function public.my_shortlist() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
    if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
    insert into public.parents (user_id) values (me)
        on conflict (user_id) do update set last_used = current_date where public.parents.last_used <> current_date;
    return jsonb_build_object('aspirational', '[]'::jsonb, 'realistic', '[]'::jsonb, 'backup', '[]'::jsonb)
        || coalesce((select jsonb_object_agg(t.list, t.items) from (
            select s.list, jsonb_agg(jsonb_build_object(
                'name', s.name, 'url', s.url,
                'badges', case when s.badges = '' then '[]'::jsonb else to_jsonb(string_to_array(s.badges, ',')) end,
                'note', s.note, 'addedAt', s.added_at) order by s.added_at, s.name) as items
            from public.shortlist_schools s where s.user_id = me group by s.list) t), '{}'::jsonb);
end $$;

-- Apply [{ "name": ..., "list": "realistic", "url", "badges", "note", "addedAt" }, { "name": ..., "list": null }].
-- A null list removes the school. Returns the whole list.
create function public.change_my_shortlist(changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); c jsonb;
begin
    if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
    if jsonb_typeof(changes) <> 'array' or jsonb_array_length(changes) > 300 then
        raise exception 'bad changes' using errcode = '22023';
    end if;
    insert into public.parents (user_id) values (me) on conflict do nothing;
    perform 1 from public.parents where user_id = me for update;
    for c in select * from jsonb_array_elements(changes) loop
        if c->>'list' is null then
            delete from public.shortlist_schools where user_id = me and name = c->>'name';
        else
            insert into public.shortlist_schools (user_id, name, list, url, badges, note, added_at)
            values (me, c->>'name', c->>'list', coalesce(c->>'url', ''), coalesce(c->>'badges', ''),
                    coalesce(c->>'note', ''), coalesce((c->>'addedAt')::timestamptz, now()))
            on conflict (user_id, name) do update
                set list = excluded.list, url = excluded.url, badges = excluded.badges, note = excluded.note;
        end if;
    end loop;
    -- Room for every school in the guide with notes, but not for abuse.
    if (select count(*) > 300 or sum(length(name) + length(url) + length(badges) + length(note)) > 60000
        from public.shortlist_schools where user_id = me) then
        raise exception 'list too large' using errcode = '22023';
    end if;
    return public.my_shortlist();
end $$;

-- Removes the login, the email address and the shortlist.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
    if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
    delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.my_shortlist(), public.change_my_shortlist(jsonb), public.delete_my_account()
    from public, anon, authenticated;
grant execute on function public.my_shortlist(), public.change_my_shortlist(jsonb), public.delete_my_account()
    to authenticated;
