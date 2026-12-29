create schema if not exists jobtrack_private;
revoke all on schema jobtrack_private from public,anon,authenticated;
create table public.jobtrack_jobs (
 id bigint generated always as identity primary key,
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 company text not null check(char_length(company) between 1 and 100),
 role text not null check(char_length(role) between 1 and 100),
 status text not null check(status in ('Saved','Applied','Interview','Offer','Rejected')),
 applied text not null default '' check(applied='' or applied ~ '^\d{4}-\d{2}-\d{2}$'),
 followup text not null default '' check(followup='' or followup ~ '^\d{4}-\d{2}-\d{2}$'),
 notes text not null default '' check(char_length(notes)<=3000),
 link text not null default '' check(char_length(link)<=500 and (link='' or link ~ '^https?://')),
 interview_at text not null default '' check(interview_at='' or interview_at ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'),
 created bigint not null default (extract(epoch from clock_timestamp())*1000)::bigint
);
create index jobtrack_jobs_owner_created on public.jobtrack_jobs(user_id,created desc);
alter table public.jobtrack_jobs enable row level security;
revoke all on public.jobtrack_jobs from anon,authenticated;
grant select,insert,update,delete on public.jobtrack_jobs to authenticated;
grant usage,select on sequence public.jobtrack_jobs_id_seq to authenticated;
create policy jobs_select on public.jobtrack_jobs for select to authenticated using((select auth.uid())=user_id);
create policy jobs_insert on public.jobtrack_jobs for insert to authenticated with check((select auth.uid())=user_id);
create policy jobs_update on public.jobtrack_jobs for update to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
create policy jobs_delete on public.jobtrack_jobs for delete to authenticated using((select auth.uid())=user_id);
create table public.jobtrack_events(
 id bigint generated always as identity primary key,
 job_id bigint not null references public.jobtrack_jobs(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 status text not null,
 kind text not null,
 at bigint not null default (extract(epoch from clock_timestamp())*1000)::bigint
);
create index jobtrack_events_job_at on public.jobtrack_events(job_id,at desc);
create index jobtrack_events_owner on public.jobtrack_events(user_id);
alter table public.jobtrack_events enable row level security;
revoke all on public.jobtrack_events from anon,authenticated;
grant select on public.jobtrack_events to authenticated;
create policy events_select on public.jobtrack_events for select to authenticated using((select auth.uid())=user_id);
create function jobtrack_private.log_status() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is distinct from new.user_id then raise exception 'Unauthorized'; end if;
 if tg_op='INSERT' then
 insert into public.jobtrack_events(job_id,user_id,status,kind) values(new.id,new.user_id,new.status,'Application added');
 elsif old.status is distinct from new.status then
 insert into public.jobtrack_events(job_id,user_id,status,kind) values(new.id,new.user_id,new.status,'Status changed');
 end if;
 return new;
end; $$;
revoke all on function jobtrack_private.log_status() from public,anon,authenticated;
create trigger jobtrack_status_log after insert or update of status on public.jobtrack_jobs for each row execute function jobtrack_private.log_status();
