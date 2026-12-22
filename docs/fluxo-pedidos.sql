-- Fluxo de Pedidos - Lojas (22/12/2026, pedido do Aldemar via Douglas)
-- As compradoras lançam cada pedido de compra das lojas (ISA = Exposição Paulista, VIA = Via Closet) com o valor
-- total e o mês de entrega. À medida que a mercadoria chega, dão baixa (recebido) — pode ser parcial — ou cancelam.
-- Saldo aberto a contabilizar = pedidos − baixas, por mês de entrega. Esse saldo entra sozinho no Fluxo de Caixa,
-- na linha "Pedidos a faturar" das Lojas (otb_linhas.fonte = 'pedidos_lojas'), nos meses em que a loja tem pedido.
-- Quem lança e vê: admin ou can_pedidos_lojas. Quem vê o Fluxo de Caixa recebe só o saldo por mês (RPC).

alter table public.user_profiles add column if not exists can_pedidos_lojas boolean not null default false;

create table if not exists public.pedidos_lojas (
  id            uuid primary key default gen_random_uuid(),
  loja          text not null check (loja in ('ISA', 'VIA')),
  fornecedor    text not null check (length(trim(fornecedor)) > 0),
  numero        text,
  mes           date not null check (extract(day from mes) = 1),
  valor         numeric(14,2) not null check (valor > 0),
  obs           text,
  criado_em     timestamptz not null default now(),
  criado_by     uuid default auth.uid(),
  criado_por    text,
  atualizado_em timestamptz,
  atualizado_por text
);
create index if not exists pedidos_lojas_loja_mes on public.pedidos_lojas (loja, mes);

create table if not exists public.pedidos_lojas_baixas (
  id         uuid primary key default gen_random_uuid(),
  pedido_id  uuid not null references public.pedidos_lojas(id) on delete cascade,
  tipo       text not null check (tipo in ('recebido', 'cancelado')),
  valor      numeric(14,2) not null check (valor > 0),
  data       date not null default current_date,
  obs        text,
  criado_em  timestamptz not null default now(),
  criado_by  uuid default auth.uid(),
  criado_por text
);
create index if not exists pedidos_lojas_baixas_pedido on public.pedidos_lojas_baixas (pedido_id);

create or replace function public.pedidos_lojas_pode() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_profiles p
                 where p.id = auth.uid() and (p.is_admin or p.can_pedidos_lojas = true));
$$;
revoke all on function public.pedidos_lojas_pode() from public, anon;
grant execute on function public.pedidos_lojas_pode() to authenticated;

create or replace function public.pedidos_lojas_nome() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(full_name, ''), email) from public.user_profiles where id = auth.uid();
$$;
revoke all on function public.pedidos_lojas_nome() from public, anon;

-- Pedido: carimba quem lançou/alterou; o valor nunca pode ficar menor que o que já teve baixa.
create or replace function public.pedidos_lojas_carimbo() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_baixas numeric;
begin
  if tg_op = 'INSERT' then
    new.criado_em := now(); new.criado_by := auth.uid(); new.criado_por := public.pedidos_lojas_nome();
    new.atualizado_em := null; new.atualizado_por := null;
  else
    new.criado_em := old.criado_em; new.criado_by := old.criado_by; new.criado_por := old.criado_por;
    select coalesce(sum(valor), 0) into v_baixas from public.pedidos_lojas_baixas where pedido_id = old.id;
    if new.valor < v_baixas then
      raise exception 'O valor do pedido não pode ficar menor que o que já teve baixa (R$ %)', replace(to_char(v_baixas, 'FM999999990.00'), '.', ',');
    end if;
    new.atualizado_em := now(); new.atualizado_por := public.pedidos_lojas_nome();
  end if;
  return new;
end $$;
drop trigger if exists trg_pedidos_lojas_carimbo on public.pedidos_lojas;
create trigger trg_pedidos_lojas_carimbo before insert or update on public.pedidos_lojas
  for each row execute function public.pedidos_lojas_carimbo();

-- Baixa: a soma das baixas de um pedido não pode passar do valor do pedido.
create or replace function public.pedidos_lojas_baixa_confere() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_valor numeric; v_outras numeric;
begin
  select valor into v_valor from public.pedidos_lojas where id = new.pedido_id for update;
  select coalesce(sum(valor), 0) into v_outras from public.pedidos_lojas_baixas
   where pedido_id = new.pedido_id and id <> new.id;
  if v_outras + new.valor > v_valor then
    raise exception 'A baixa passa do saldo do pedido (saldo: R$ %)', replace(to_char(v_valor - v_outras, 'FM999999990.00'), '.', ',');
  end if;
  if tg_op = 'INSERT' then
    new.criado_em := now(); new.criado_by := auth.uid(); new.criado_por := public.pedidos_lojas_nome();
  else
    new.criado_em := old.criado_em; new.criado_by := old.criado_by; new.criado_por := old.criado_por;
  end if;
  return new;
end $$;
drop trigger if exists trg_pedidos_lojas_baixa_confere on public.pedidos_lojas_baixas;
create trigger trg_pedidos_lojas_baixa_confere before insert or update on public.pedidos_lojas_baixas
  for each row execute function public.pedidos_lojas_baixa_confere();

alter table public.pedidos_lojas enable row level security;
alter table public.pedidos_lojas_baixas enable row level security;
revoke all on public.pedidos_lojas, public.pedidos_lojas_baixas from anon;
revoke all on public.pedidos_lojas, public.pedidos_lojas_baixas from authenticated;
grant select, insert, update, delete on public.pedidos_lojas, public.pedidos_lojas_baixas to authenticated;

drop policy if exists pedidos_lojas_tudo on public.pedidos_lojas;
create policy pedidos_lojas_tudo on public.pedidos_lojas for all to authenticated
  using (public.pedidos_lojas_pode()) with check (public.pedidos_lojas_pode());
drop policy if exists pedidos_lojas_baixas_tudo on public.pedidos_lojas_baixas;
create policy pedidos_lojas_baixas_tudo on public.pedidos_lojas_baixas for all to authenticated
  using (public.pedidos_lojas_pode()) with check (public.pedidos_lojas_pode());

-- Saldo por loja e mês de entrega: o Fluxo de Caixa lê só isto (quem vê o Fluxo de Caixa não vê os pedidos).
create or replace function public.pedidos_lojas_saldo()
returns table (loja text, mes date, pedidos numeric, baixas numeric, saldo numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.user_profiles p where p.id = auth.uid()
                 and (p.is_admin or p.can_pedidos_lojas = true or p.can_otb = true or p.can_otb_editar = true)) then
    return;
  end if;
  return query
    select p.loja, p.mes, sum(p.valor)::numeric, coalesce(sum(b.tot), 0)::numeric, (sum(p.valor) - coalesce(sum(b.tot), 0))::numeric
      from public.pedidos_lojas p
      left join (select pedido_id, sum(valor) tot from public.pedidos_lojas_baixas group by pedido_id) b on b.pedido_id = p.id
     group by p.loja, p.mes
     order by p.loja, p.mes;
end $$;
revoke all on function public.pedidos_lojas_saldo() from public, anon;
grant execute on function public.pedidos_lojas_saldo() to authenticated;

-- Fluxo de Caixa: a linha "Pedidos a faturar" das Lojas passa a vir do Fluxo de Pedidos.
alter table public.otb_linhas add column if not exists fonte text;
update public.otb_linhas set fonte = 'pedidos_lojas' where bloco = 'lojas' and nome = 'Pedidos a faturar' and fonte is null;
