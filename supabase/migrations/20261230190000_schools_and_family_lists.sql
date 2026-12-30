-- Willington Future Schools: school listings and family shortlists.
--
-- schools          public, read-only through the API. Edit it in the Supabase Table Editor.
-- family_lists     one row per family. Holds no email, name or password, only a
--                  one-way hash of the family's private code.
-- family_schools   the schools on each family's list, one row per school, so two
--                  parents editing at once do not overwrite each other.
--
-- The family tables cannot be read or written directly through the API. The only
-- way in is the functions below, which all need the family's code.

create table public.schools (
    id                  bigint generated always as identity primary key,
    name                text not null check (btrim(name) <> ''),
    section             text not null check (section in (
                            'coed-day', 'girls-day', 'boys-day',
                            'coed-boarding', 'girls-boarding', 'boys-boarding',
                            'prep-13',
                            'grammar-sutton-boys', 'grammar-sutton-girls',
                            'grammar-kingston-boys', 'grammar-kingston-girls',
                            'state-merton', 'state-wandsworth')),
    website             text not null check (website ~* '^https?://'),
    badges              text not null default '',
    search_words        text not null default '',
    scholarship_url     text check (scholarship_url ~* '^https?://'),
    scholarship_badges  text not null default '',
    admissions_url      text check (admissions_url ~* '^https?://'),
    visible             boolean not null default true,
    unique (name, section)
);
comment on table  public.schools is 'One row per school shown in the guide. Changes appear on the site within about a minute.';
comment on column public.schools.section is 'Which part of the guide the school is listed under.';
comment on column public.schools.badges is 'Labels shown on the card, separated by commas. Include ISEB to list the school under the ISEB filter.';
comment on column public.schools.search_words is 'Extra words that find this school in the search box, such as its area or initials.';
comment on column public.schools.scholarship_url is 'Leave empty to keep the school out of Scholarship Links.';
comment on column public.schools.admissions_url is 'Leave empty to keep the school out of the admissions Quick Links.';
comment on column public.schools.visible is 'Untick to hide the school without deleting it.';

alter table public.schools enable row level security;
revoke all on public.schools from anon, authenticated;
grant select on public.schools to anon, authenticated;
create policy "Anyone can read visible schools" on public.schools
    for select to anon, authenticated using (visible);

create table public.family_lists (
    id          bigint generated always as identity primary key,
    code_hash   text not null unique,
    created_on  date not null default current_date,
    last_used   date not null default current_date
);
create table public.family_schools (
    family_id   bigint not null references public.family_lists (id) on delete cascade,
    name        text not null check (char_length(name) between 1 and 200),
    list        text not null check (list in ('aspirational', 'realistic', 'backup')),
    url         text not null default '' check (char_length(url) <= 500),
    badges      text not null default '' check (char_length(badges) <= 1000),
    note        text not null default '' check (char_length(note) <= 4000),
    added_at    timestamptz not null default now(),
    primary key (family_id, name)
);
alter table public.family_lists enable row level security;
alter table public.family_schools enable row level security;
revoke all on public.family_lists, public.family_schools from anon, authenticated;

create schema if not exists private;
revoke all on schema private from public;

create function private.code_hash(code text) returns text
language sql immutable set search_path = '' as
$$ select encode(sha256(convert_to(code, 'UTF8')), 'hex') $$;

-- Everything on one family's list, in the shape the website uses.
create function private.family_json(fid bigint) returns jsonb
language sql stable set search_path = '' as $$
    select jsonb_build_object('aspirational', '[]'::jsonb, 'realistic', '[]'::jsonb, 'backup', '[]'::jsonb)
        || coalesce((select jsonb_object_agg(t.list, t.items) from (
            select s.list, jsonb_agg(jsonb_build_object(
                'name', s.name, 'url', s.url,
                'badges', case when s.badges = '' then '[]'::jsonb else to_jsonb(string_to_array(s.badges, ',')) end,
                'note', s.note, 'addedAt', s.added_at) order by s.added_at, s.name) as items
            from public.family_schools s where s.family_id = fid group by s.list) t), '{}'::jsonb)
$$;

-- Apply [{ "name": ..., "list": "realistic", "url", "badges", "note", "addedAt" }, { "name": ..., "list": null }].
-- A null list removes the school.
create function private.apply_changes(fid bigint, changes jsonb) returns void
language plpgsql set search_path = '' as $$
declare c jsonb;
begin
    if jsonb_typeof(changes) <> 'array' or jsonb_array_length(changes) > 300 then
        raise exception 'bad changes' using errcode = '22023';
    end if;
    for c in select * from jsonb_array_elements(changes) loop
        if c->>'list' is null then
            delete from public.family_schools where family_id = fid and name = c->>'name';
        else
            insert into public.family_schools (family_id, name, list, url, badges, note, added_at)
            values (fid, c->>'name', c->>'list', coalesce(c->>'url', ''), coalesce(c->>'badges', ''),
                    coalesce(c->>'note', ''), coalesce((c->>'addedAt')::timestamptz, now()))
            on conflict (family_id, name) do update
                set list = excluded.list, url = excluded.url, badges = excluded.badges, note = excluded.note;
        end if;
    end loop;
    -- Room for every school in the guide with notes, but not for abuse.
    if (select count(*) > 300 or sum(length(name) + length(url) + length(badges) + length(note)) > 60000
        from public.family_schools where family_id = fid) then
        raise exception 'list too large' using errcode = '22023';
    end if;
end $$;

create function public.family_create(code text, changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fid bigint;
begin
    if code !~ '^[0-9A-HJKMNP-TV-Z]{16}$' then raise exception 'bad code' using errcode = '22023'; end if;
    -- A ceiling far above the school's size, so nobody can fill the database.
    if (select count(*) from public.family_lists) >= 3000 then
        raise exception 'full' using errcode = '53400';
    end if;
    insert into public.family_lists (code_hash) values (private.code_hash(code)) returning id into fid;
    perform private.apply_changes(fid, changes);
    return private.family_json(fid);
end $$;

-- Returns null when the code is not known.
create function public.family_open(code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fid bigint;
begin
    select id into fid from public.family_lists where code_hash = private.code_hash(code);
    if fid is null then return null; end if;
    update public.family_lists set last_used = current_date where id = fid and last_used <> current_date;
    return private.family_json(fid);
end $$;

create function public.family_change(code text, changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fid bigint;
begin
    select id into fid from public.family_lists where code_hash = private.code_hash(code) for update;
    if fid is null then return null; end if;
    perform private.apply_changes(fid, changes);
    update public.family_lists set last_used = current_date where id = fid and last_used <> current_date;
    return private.family_json(fid);
end $$;

create function public.family_delete(code text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
    delete from public.family_lists where code_hash = private.code_hash(code);
    return found;
end $$;

revoke all on all functions in schema private from public;
revoke all on function public.family_create(text, jsonb), public.family_open(text),
    public.family_change(text, jsonb), public.family_delete(text) from public, anon, authenticated;
grant execute on function public.family_create(text, jsonb), public.family_open(text),
    public.family_change(text, jsonb), public.family_delete(text) to anon;
