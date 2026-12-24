create schema score;
revoke all on schema score from public,anon,authenticated;
create table score.people(
 id text primary key check(id ~ '^[0-9]{11}$'), name text not null,
 student_hash text not null, admin_hash text,
 files text[] not null default '{}', stamp uuid, submitted timestamptz,
 score numeric(7,2) check(score between 0 and 99999),
 note text default '', returned boolean default false,
 history jsonb not null default '[]');
create table score.settings(singleton boolean primary key default true check(singleton), deadline timestamptz, demo boolean default true);
insert into score.settings default values;
create table score.sessions(hash text primary key,id text references score.people on delete cascade,admin boolean,expires timestamptz);
create table score.staged(path text primary key,id text references score.people,created timestamptz default now());
create table score.limits(k text primary key,n int,until timestamptz);
create table score.audit(at timestamptz default now(),actor text,event text);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
select b,b,false,1048576,array['image/jpeg'] from unnest(array['score-proof','score-probe']) b;
alter table score.people add column materials jsonb not null default '{}';
create or replace view score.records as select id,name,case when cardinality(files)>0 then array_to_json(files)::text end files,stamp,submitted,score,note,returned,history::text,materials from score.people;
alter table score.settings add column invite text not null default replace(gen_random_uuid()::text,'-','');
alter table score.staged add column session_hash text;
alter table score.people alter column student_hash drop not null;
update score.people set student_hash=null where stamp is null;
delete from score.sessions where not admin;
create or replace function public.score_api(p jsonb) returns jsonb
language plpgsql security definer set search_path=score,pg_catalog as $$
declare
 a text:=p->>'action'; who text:=p->>'id'; s sessions; r people; cfg settings;
 details jsonb; info jsonb; cnt int; paths text[]; ev text; keyname text:=p->>'key';
begin
 select * into cfg from settings;
 info:=jsonb_build_object('deadline',cfg.deadline,'demo',cfg.demo,'serverTime',floor(extract(epoch from clock_timestamp())*1000));
 if a='info' then return info; end if;
 delete from limits where until<now();
 insert into limits values ((case when a in ('login','student','test') then a else 'api' end)||(p->>'ip'),1,now()+interval '1 min')
 on conflict(k) do update set n=limits.n+1 returning n into cnt;
 if cnt>(case when a='test' then 5 when a in ('login','student') then 90 else 3000 end) then return '{"error":"请求过多，请稍后重试"}'; end if;
 if a='test' then return jsonb_build_object('ok',cfg.demo); end if;
 if a in ('login','student') then
 select * into r from people where id=who and name=p->>'name' for update;
 if a='student' and p->>'first'='true' then
 if (p->>'invite') is distinct from cfg.invite then return '{"error":"请从班群里的完整收集链接进入"}'; end if;
 if cfg.deadline<=clock_timestamp() then return '{"error":"已截止，仅可凭码查看"}'; end if;
 if r.id is null or r.stamp is not null then return '{"error":"请核对姓名和学号。已交过请切换到「查看或修改」，如有疑问请联系班长。"}';end if;
 else
 if r.id is null or (case when a='login' then r.admin_hash else r.student_hash end) is distinct from (p->>'secret') or p->>'secret' is null then return '{"error":"请核对姓名、完整学号和凭证"}';end if;
 end if;
 delete from sessions where expires<=now();
 insert into sessions values(p->>'newhash',who,a='login',now()+interval '2 hours');
 if (a='login' or (a='student' and r.stamp is not null)) and p->>'remember'='true' then
 update sessions set expires=now()+interval '30 days' where hash=p->>'newhash' and id=who;
 end if;
 insert into audit(actor,event) values(who,a);
 return info;
 end if;
 select * into s from sessions where hash=p->>'hash' and expires>now();
 if s.id is null then return '{"error":"登录失效，请重新验证"}';end if;
 if a='logout' then delete from sessions where hash=s.hash;return info;end if;
 if not s.admin then
 select * into r from people where id=s.id for update;
 if not exists(select from sessions where hash=s.hash and expires>now()) then return '{"error":"会话已失效，请凭修改码重新进入"}';end if;
 end if;
 if a='image' and exists(select from people where (s.admin or id=s.id) and keyname=any(files)) then return '{"ok":true}';end if;
 if s.admin then
 if a='list' then return info||jsonb_build_object('invite',cfg.invite,'rows',(select jsonb_agg(t order by id) from records t),'log',(select jsonb_agg(l) from (select at,event from audit where event like '截止%' order by at desc limit 50) l));end if;
 if a='deadline' then
 update settings set deadline=nullif(p->>'deadline','')::timestamptz where singleton returning * into cfg;
 insert into audit(actor,event) values(s.id,'截止时间调整为 '||coalesce(to_char(cfg.deadline at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI'),'不限时'));return '{"ok":true}';
 end if;
 select * into r from people where id=who for update;
 if r.id is null then return '{"error":"记录不存在"}';end if;
 if a='renew' and r.stamp is not null then
 update people set student_hash=p->>'newhash' where id=who;
 delete from sessions where id=who and not admin;ev:='重置个人码';
 elsif a in ('score','return') and r.stamp is not null and r.stamp::text=p->>'stamp' then
 if a='return' and coalesce(trim(p->>'note'),'')='' then return '{"error":"请填写退回原因"}';end if;
 update people set returned=a='return',note=left(p->>'note',500),stamp=gen_random_uuid(),
 score=case when a='score' then (p->>'score')::numeric end where id=who;
 ev:=case when a='score' then '核定 '||(p->>'score')||' 分' else '退回修改' end||' '||left(p->>'note',500);
 else return '{"error":"记录已变化，请刷新后重试"}';end if;
 else
 who:=s.id;
 if a='mine' then return info||jsonb_build_object('row',(select to_jsonb(t) from records t where id=who));end if;
 select * into r from people where id=who for update;
 select * into cfg from settings for share;
 if cfg.deadline<=clock_timestamp() then return '{"error":"已截止，仅可查看"}';end if;
 if coalesce(r.stamp::text,'') is distinct from (p->>'stamp') then return '{"error":"记录已变化，请重新读取"}';end if;
 if a='stage' then
 if (select count(*) from staged where id=who)>=100 then return '{"error":"临时图片过多，请稍后重试"}';end if;
 insert into staged(path,id,session_hash) values(keyname,who,s.hash);return '{"ok":true}';
 elsif a='send' then
 paths:=array(select jsonb_array_elements_text(p->'files'));
 if cardinality(paths) not between 1 and 50 or cardinality(paths)<>(select count(distinct x) from unnest(paths)x)
 or exists(select from unnest(paths)x where not(x=any(r.files)) and not exists(select from staged join storage.objects on name=path and bucket_id='score-proof' where path=x and staged.id=who and staged.session_hash=s.hash and created>now()-interval '30 minutes')) then return '{"error":"图片无效或已过期，请重新上传"}';end if;
 if jsonb_typeof(coalesce(p->'materials','{}'::jsonb))<>'object' then return '{"error":"材料类型无效"}';end if;
 -- Preserve annotations on retained files, including requests from older clients.
 select coalesce(jsonb_object_agg(k,meta),'{}'::jsonb) into details from (
   select k,case when k=any(r.files) then r.materials->k else p->'materials'->k end meta from unnest(paths) k
 ) entries where meta is not null;
 if exists(select from jsonb_each(details) where not coalesce(
   (value->>'kind'='extra' and value->>'parent'=any(paths) and not (details ? (value->>'parent'))
      and value=jsonb_build_object('kind','extra','parent',value->>'parent'))
   or (value->>'kind'='team' and length(trim(value->>'team')) between 1 and 40 and length(trim(value->>'role')) between 1 and 30
      and value=jsonb_build_object('kind','team','team',value->>'team','role',value->>'role')),false))
 then return '{"error":"请为补充截图关联同一活动的个人证明，并填全团队信息"}';end if;
 if r.files=paths then return '{"error":"请先修改材料"}';end if;
 delete from staged where path=any(paths) and id=who;
 insert into staged(path,id,created) select x,who,now()-interval '1 hour' from unnest(r.files)x where not(x=any(paths));
 if r.stamp is null then
 if p->>'issue' is distinct from 'true' or p->>'newhash' is null then return '{"error":"请刷新页面后重试"}';end if;
 update people set student_hash=p->>'newhash' where id=who;
 delete from sessions where id=who and not admin and hash<>s.hash;
 if p->>'remember'='true' then
 update sessions set expires=now()+interval '30 days' where hash=s.hash and not admin;
 end if;
 end if;
 update people set materials=details,files=paths,stamp=gen_random_uuid(),submitted=now(),score=null,note='',returned=false where id=who;
 ev:='提交 '||cardinality(paths)||' 张';
 else return '{"error":"无权执行该操作"}';end if;
 end if;
 update people set history=history||jsonb_build_array(jsonb_build_object('at',now(),'event',ev)) where id=who;
 return jsonb_build_object('ok',true,'issued',a='send' and r.stamp is null);
end $$;
revoke all on function public.score_api(jsonb) from public,anon,authenticated;
grant execute on function public.score_api(jsonb) to service_role;
create function public.score_gc(done text[]) returns text[] language plpgsql security definer set search_path=score,pg_catalog as $$
begin
 delete from staged where path=any(done) and created<now()-interval '35 minutes';
 return array(select path from staged where created<now()-interval '35 minutes' limit 50);
end $$;
revoke all on function public.score_gc(text[]) from public,anon,authenticated;
grant execute on function public.score_gc(text[]) to service_role;
do $$declare t text;begin foreach t in array array['people','sessions','staged','limits','audit','settings'] loop execute format('alter table score.%I enable row level security',t); end loop;end $$;
