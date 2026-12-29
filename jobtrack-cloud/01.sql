create extension if not exists pg_cron;
create extension if not exists pg_net;
create schema jobtrack_internal;
revoke all on schema jobtrack_internal from public,anon,authenticated;
create table public.jobtrack_profiles(
 user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 skills text not null check(length(trim(skills)) between 1 and 1200 and cardinality(string_to_array(skills,','))<=60),
 role text not null default '' check(length(role)<=120),
 location text not null default '' check(length(location)<=120),
 remote boolean not null default false,
 years smallint check(years between 0 and 60),
 threshold smallint not null default 40 check(threshold between 0 and 100),
 last_run timestamptz,
 outcome text check(outcome in ('ok','partial','failed'))
);
create table public.jobtrack_alerts(
 user_id uuid not null default auth.uid() references public.jobtrack_profiles(user_id) on delete cascade,
 link text not null check(length(link)<=500 and link ~ '^https://jobs[.]ashbyhq[.]com/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/application$'),
 company text not null check(length(company)<=100),role text not null check(length(role)<=300),
 location text not null check(length(location)<=500),board text not null check(length(board)<=80),
 state text not null default 'Unread' check(state in ('Unread','Reviewed','Saved','Dismissed','Tracked')),
 created_at timestamptz not null default now(), primary key(user_id,link)
);
create index jt_alert_age on public.jobtrack_alerts(created_at);
create table public.jobtrack_tickets(
 ticket uuid primary key, expires timestamptz not null, probe boolean not null
);
alter table public.jobtrack_profiles enable row level security;
alter table public.jobtrack_alerts enable row level security;
alter table public.jobtrack_tickets enable row level security;
revoke all on public.jobtrack_profiles, public.jobtrack_alerts, public.jobtrack_tickets from public,anon,authenticated,service_role;
grant select,delete on public.jobtrack_tickets to service_role;
grant select,update(last_run,outcome) on public.jobtrack_profiles to service_role;
grant select,insert on public.jobtrack_alerts to service_role;
grant select,delete,insert(skills,role,location,remote,years,threshold),update(skills,role,location,remote,years,threshold) on public.jobtrack_profiles to authenticated;
grant select,insert(link,company,role,location,board,state),update(state) on public.jobtrack_alerts to authenticated;
create policy own_profile on public.jobtrack_profiles for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy own_alerts on public.jobtrack_alerts for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create function jobtrack_internal.dispatch(probe_only boolean default false) returns bigint language plpgsql security invoker set search_path='' as $$
declare nonce uuid:=gen_random_uuid(); request_id bigint;
begin
 delete from public.jobtrack_tickets where expires<now();
 if not probe_only then
   delete from public.jobtrack_alerts where created_at<now()-interval '90 days';
   if not exists(select 1 from public.jobtrack_profiles) then return null; end if;
 end if;
 insert into public.jobtrack_tickets values(nonce,now()+interval '2 minutes',probe_only);
 select net.http_post(url:='https://PROJECT_REF.supabase.co/functions/v1/jobtrack-daily',
 headers:=jsonb_build_object('Content-Type','application/json','x-jobtrack-ticket',nonce::text),
 body:='{}'::jsonb,timeout_milliseconds:=55000) into request_id;
 return request_id;
end $$;
revoke all on function jobtrack_internal.dispatch(boolean) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';