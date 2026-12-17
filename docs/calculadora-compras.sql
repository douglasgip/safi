-- Calculadora de Compras (12/2026, pedido do Fabiano)
-- Base do cálculo por loja. Regra do Fabiano: margem de 45% = 25% de gastos operacionais + 20% de resultado
-- (custo ÷ 0,55). As compradoras leem pela porta pública (sem login);
-- só admin ou quem tem can_calc_compras altera.

alter table public.user_profiles add column if not exists can_calc_compras boolean not null default false;

create table if not exists public.calc_compras_margens (
  operacao    text primary key check (operacao in ('Exposicao', 'ViaCloset', 'Ecommerce')),
  gastos      numeric(5,2) not null check (gastos >= 0),
  resultado   numeric(5,2) not null check (resultado >= 0),
  margem      numeric(5,2) generated always as (gastos + resultado) stored,
  ordem       int not null default 0,
  updated_at  timestamptz not null default now(),
  updated_by  uuid,
  updated_por text,
  check (gastos + resultado >= 1 and gastos + resultado <= 95)
);

insert into public.calc_compras_margens (operacao, gastos, resultado, ordem) values
  ('Exposicao', 25, 20, 1), ('ViaCloset', 25, 20, 2), ('Ecommerce', 25, 20, 3)
on conflict (operacao) do nothing;

-- Histórico de toda mudança da base (quem, quando, de quanto para quanto).
create table if not exists public.calc_compras_margens_hist (
  id          bigint generated always as identity primary key,
  operacao    text not null,
  gastos_de   numeric(5,2),
  gastos_para numeric(5,2) not null,
  resultado_de   numeric(5,2),
  resultado_para numeric(5,2) not null,
  alterado_em timestamptz not null default now(),
  alterado_by uuid,
  alterado_por text
);

create or replace function public.calc_compras_pode_editar() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_profiles p
                 where p.id = auth.uid() and (p.is_admin or p.can_calc_compras = true));
$$;
revoke all on function public.calc_compras_pode_editar() from public, anon;
grant execute on function public.calc_compras_pode_editar() to authenticated;

-- Carimba quem alterou e guarda no histórico. Só os dois percentuais podem mudar pela tela.
create or replace function public.calc_compras_margens_carimbo() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_nome text;
begin
  if new.operacao is distinct from old.operacao or new.ordem is distinct from old.ordem then
    raise exception 'Só os percentuais podem ser alterados';
  end if;
  -- (a coluna margem é calculada pelo banco e ainda não vale dentro do "before update")
  if new.gastos = old.gastos and new.resultado = old.resultado then return new; end if;
  select coalesce(nullif(full_name, ''), email) into v_nome from public.user_profiles where id = auth.uid();
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.updated_por := v_nome;
  insert into public.calc_compras_margens_hist (operacao, gastos_de, gastos_para, resultado_de, resultado_para, alterado_by, alterado_por)
  values (new.operacao, old.gastos, new.gastos, old.resultado, new.resultado, auth.uid(), v_nome);
  return new;
end $$;

drop trigger if exists trg_calc_compras_margens_carimbo on public.calc_compras_margens;
create trigger trg_calc_compras_margens_carimbo before update on public.calc_compras_margens
  for each row execute function public.calc_compras_margens_carimbo();

alter table public.calc_compras_margens enable row level security;
alter table public.calc_compras_margens_hist enable row level security;

drop policy if exists calc_compras_margens_ler on public.calc_compras_margens;
create policy calc_compras_margens_ler on public.calc_compras_margens
  for select to authenticated using (public.calc_compras_pode_editar());
drop policy if exists calc_compras_margens_editar on public.calc_compras_margens;
create policy calc_compras_margens_editar on public.calc_compras_margens
  for update to authenticated using (public.calc_compras_pode_editar()) with check (public.calc_compras_pode_editar());
drop policy if exists calc_compras_margens_hist_ler on public.calc_compras_margens_hist;
create policy calc_compras_margens_hist_ler on public.calc_compras_margens_hist
  for select to authenticated using (public.calc_compras_pode_editar());

revoke all on public.calc_compras_margens, public.calc_compras_margens_hist from anon;
revoke all on public.calc_compras_margens, public.calc_compras_margens_hist from authenticated;
grant select, update (gastos, resultado) on public.calc_compras_margens to authenticated;
grant select on public.calc_compras_margens_hist to authenticated;

-- Porta pública: devolve só loja e margem (nem a divisão gastos/resultado, nem quem alterou).
create or replace function public.calc_compras_margens_publica()
returns table (operacao text, margem numeric)
language sql stable security definer set search_path = public as $$
  select m.operacao, m.margem from public.calc_compras_margens m order by m.ordem;
$$;
revoke all on function public.calc_compras_margens_publica() from public;
grant execute on function public.calc_compras_margens_publica() to anon, authenticated;
