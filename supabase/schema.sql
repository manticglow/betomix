-- بيتومكس — قاعدة بيانات بوابة المصنع على Supabase
-- شغّل هذا الملف كاملًا من: Supabase › SQL Editor › New query › Run

-- ١) ملفات المستخدمين والأدوار
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  role text not null default 'customer' check (role in ('admin','manager','sales','finance','dispatch','qc','store','hr','driver','customer')),
  customer_id text,
  phone text default '',
  active boolean not null default true,
  created_at timestamptz default now()
);

-- دوال مساعدة (security definer لتفادي التكرار في السياسات)
create or replace function public.my_role() returns text language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() and active $$;
create or replace function public.my_customer() returns text language sql stable security definer set search_path = public as
$$ select customer_id from public.profiles where id = auth.uid() $$;
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.my_role() not in ('customer'), false) $$;

-- عند تسجيل مستخدم جديد: يُنشأ له ملف عميل وسجل عميل مرتبط تلقائيًا
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare cid text := 'cus_' || replace(new.id::text, '-', '');
begin
  insert into public.customers (id, customer_id, data) values (cid, cid, jsonb_build_object(
    'id', cid, 'name', coalesce(new.raw_user_meta_data->>'name', new.email), 'phone', coalesce(new.raw_user_meta_data->>'phone', ''),
    'city', '', 'terms', 'cash', 'creditLimit', 0, 'vat', '', 'cr', '', 'active', true));
  insert into public.profiles (id, name, role, customer_id, phone)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', new.email), 'customer', cid, coalesce(new.raw_user_meta_data->>'phone', ''));
  return new;
end $$;

-- ٢) جداول البيانات (كل سجل محفوظ كـ JSON مع رقم العميل لصلاحيات العرض)
do $$ declare t text; begin
  foreach t in array array['catalog','customers','projects','vehicles','settings','orders','tickets','samples','invoices','payments','maintenance','stocklog','audit','attendance','hrreq'] loop
    execute format('create table if not exists public.%I (id text primary key, customer_id text, data jsonb not null, updated_at timestamptz default now())', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ٣) سياسات الأمان (RLS)
alter table public.profiles enable row level security;
drop policy if exists p_self on public.profiles;
create policy p_self on public.profiles for select using (id = auth.uid() or public.is_staff());
drop policy if exists p_admin on public.profiles;
create policy p_admin on public.profiles for update using (public.my_role() = 'admin');

do $$ declare t text; begin
  -- جداول مرجعية: الكل يقرأ، الموظفون يكتبون
  foreach t in array array['catalog','settings','vehicles','maintenance','stocklog'] loop
    execute format('drop policy if exists r_all on public.%I', t);
    execute format('create policy r_all on public.%I for select using (auth.uid() is not null)', t);
    execute format('drop policy if exists w_staff on public.%I', t);
    execute format('create policy w_staff on public.%I for all using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
  -- جداول العميل: الموظف يرى كل شيء، والعميل يرى سجلاته فقط
  foreach t in array array['customers','projects','orders','tickets','samples','invoices','payments'] loop
    execute format('drop policy if exists r_own on public.%I', t);
    execute format('create policy r_own on public.%I for select using (public.is_staff() or customer_id = public.my_customer())', t);
    execute format('drop policy if exists w_staff on public.%I', t);
    execute format('create policy w_staff on public.%I for all using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
end $$;

-- سجل التدقيق: كل مستخدم مسجّل يضيف، والقراءة للإدارة ومدير النظام فقط، ولا تعديل ولا حذف
drop policy if exists a_ins on public.audit;
create policy a_ins on public.audit for insert with check (auth.uid() is not null and data->>'by' = auth.uid()::text);
drop policy if exists a_read on public.audit;
create policy a_read on public.audit for select using (public.my_role() in ('admin','manager'));

-- الموارد البشرية: الموظف يسجل حضوره ويقدم طلباته ويقرأ سجله، والموارد البشرية والإدارة تقرأ وتعتمد الكل
do $$ declare t text; begin
  foreach t in array array['attendance','hrreq'] loop
    execute format('drop policy if exists h_read on public.%I', t);
    execute format('create policy h_read on public.%I for select using (data->>''userId'' = auth.uid()::text or public.my_role() in (''admin'',''manager'',''hr''))', t);
    execute format('drop policy if exists h_ins on public.%I', t);
    execute format('create policy h_ins on public.%I for insert with check (public.is_staff() and (data->>''userId'' = auth.uid()::text or public.my_role() in (''admin'',''manager'',''hr'')))', t);
    execute format('drop policy if exists h_upd on public.%I', t);
    execute format('create policy h_upd on public.%I for update using (data->>''userId'' = auth.uid()::text or public.my_role() in (''admin'',''manager'',''hr'')) with check (public.my_role() in (''admin'',''manager'',''hr'') or (data->>''userId'' = auth.uid()::text and coalesce(data->>''status'',''pending'') in (''pending'',''cancelled'')))', t);
    execute format('drop policy if exists h_del on public.%I', t);
    execute format('create policy h_del on public.%I for delete using (public.my_role() in (''admin'',''hr''))', t);
  end loop;
end $$;

-- العميل يضيف مشاريعه وطلباته ويعدّل طلبه (اعتماد العرض أو الإلغاء)
drop policy if exists c_ins on public.projects;
create policy c_ins on public.projects for insert with check (customer_id = public.my_customer());
drop policy if exists c_upd on public.projects;
create policy c_upd on public.projects for update using (customer_id = public.my_customer());
drop policy if exists c_ins on public.orders;
create policy c_ins on public.orders for insert with check (customer_id = public.my_customer() and data->>'status' = 'new');
drop policy if exists c_upd on public.orders;
create policy c_upd on public.orders for update using (customer_id = public.my_customer() and data->>'status' in ('new','quoted'))
  with check (customer_id = public.my_customer() and data->>'status' in ('new','quoted','accepted','rejected','cancelled'));

-- ٤) ربط تذاكر وعينات وفواتير العميل برقمه تلقائيًا
create or replace function public.fill_customer() returns trigger language plpgsql as $$
begin
  if new.customer_id is null and new.data ? 'orderId' then
    select o.customer_id into new.customer_id from public.orders o where o.id = new.data->>'orderId';
  end if;
  if new.customer_id is null and new.data ? 'invoiceId' then
    select i.customer_id into new.customer_id from public.invoices i where i.id = new.data->>'invoiceId';
  end if;
  new.updated_at := now();
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['tickets','samples','invoices','payments'] loop
    execute format('drop trigger if exists fill_c on public.%I', t);
    execute format('create trigger fill_c before insert or update on public.%I for each row execute function public.fill_customer()', t);
  end loop;
end $$;

-- ٥) بيانات أولية: الإعدادات وقائمة المنتجات (عدّل الأسعار من شاشة المنتجات بعد الدخول)
insert into public.settings (id, data) values
 ('company', '{"id":"company","name":"شركة صاب طيبة للخرسانة الجاهزة والمقاولات المحدودة","brand":"بيتومكس","vatRate":0.15,"whatsapp":"966500000000","quoteDays":7,"mixerDefault":10,"plants":[{"id":"pl1","name":"المصنع الرئيسي — المدن الصناعية"},{"id":"pl2","name":"محطة وادي الفرع"}]}'),
 ('perms', '{"id":"perms"}')
on conflict (id) do nothing;

insert into public.catalog (id, data) values
 ('c20','{"id":"c20","cat":"concrete","name":"خرسانة C20","unit":"م³","price":0,"fc":20,"stock":null,"active":true}'),
 ('c25','{"id":"c25","cat":"concrete","name":"خرسانة C25","unit":"م³","price":0,"fc":25,"stock":null,"active":true}'),
 ('c30','{"id":"c30","cat":"concrete","name":"خرسانة C30","unit":"م³","price":0,"fc":30,"stock":null,"active":true}'),
 ('c35','{"id":"c35","cat":"concrete","name":"خرسانة C35","unit":"م³","price":0,"fc":35,"stock":null,"active":true}'),
 ('c40','{"id":"c40","cat":"concrete","name":"خرسانة C40","unit":"م³","price":0,"fc":40,"stock":null,"active":true}'),
 ('blk20','{"id":"blk20","cat":"block","name":"بلوك مفرغ 20 سم","unit":"حبة","price":0,"stock":0,"active":true}'),
 ('curb','{"id":"curb","cat":"curb","name":"بردورة خرسانية","unit":"حبة","price":0,"stock":0,"active":true}'),
 ('int6','{"id":"int6","cat":"interlock","name":"انترلوك 6 سم","unit":"م²","price":0,"stock":0,"active":true}'),
 ('sand','{"id":"sand","cat":"aggregate","name":"رمل مغسول","unit":"م³","price":0,"stock":0,"active":true}'),
 ('g34','{"id":"g34","cat":"aggregate","name":"بحص 3/4","unit":"م³","price":0,"stock":0,"active":true}'),
 ('pump','{"id":"pump","cat":"service","name":"خدمة مضخة (للصبّة)","unit":"صبّة","price":0,"stock":null,"active":true}')
on conflict (id) do nothing;

-- ٦) بعد أن تسجّل أول حساب من البوابة، اجعله مدير النظام (ضع بريدك):
-- update public.profiles set role = 'admin', customer_id = null where id = (select id from auth.users where email = 'owner@example.com');
