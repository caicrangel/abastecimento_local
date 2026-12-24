import { Prisma } from '@prisma/client';
import {
  aplicarRodizio,
  campoConferido,
  dataLocalISO,
  devidoNoRodizio,
  distribuirRodizio,
  ehRodizio,
  naoFicaPendente,
  type CampoExtra,
  type Config,
  type DevidosRodizio,
} from '@cbh/shared';
import { prisma, type Tx } from '../db';
import { env } from '../env';
import { lerFotosExtras } from '../lib/fotos';
import { dataDB, isoData } from '../lib/util';

/**
 * Rodízio dos campos criados (ex.: "Conferir água" com a frota dividida pelos dias da semana).
 * O dia de cada veículo fica em rodizio_veiculos; a última conferência vem dos lançamentos
 * (o campo respondido em abastecimentos.extras ou a foto em fotos_extras). Quando o "Não" fica pendente,
 * só o "Sim" conta como conferido.
 */
type Db = typeof prisma | Tx;

export interface RodizioVeiculo {
  devidos: DevidosRodizio;
  slots: Record<string, number>;
}

export const camposEmRodizio = (cfg: Pick<Config, 'campos_extras'>) => cfg.campos_extras.filter((c) => c.ativo && ehRodizio(c));

const doTipo = (c: CampoExtra, tipo: string) => !c.tipos_veiculo.length || c.tipos_veiculo.includes(tipo as never);

/** Todo veículo ativo do tipo do campo ganha um dia (o mais vazio); quem saiu do campo perde o seu. */
export async function garantirRodizio(cfg: Pick<Config, 'campos_extras'>, db: Db = prisma) {
  const campos = camposEmRodizio(cfg);
  if (!campos.length) return;
  const [veics, atuais] = await Promise.all([
    db.veiculos.findMany({ where: { ativo: true }, select: { id: true, tipo: true, numero_ordem: true } }),
    db.rodizio_veiculos.findMany({ where: { campo_id: { in: campos.map((c) => c.id) } } }),
  ]);
  const hoje = dataDB(dataLocalISO(new Date(), env.TZ));
  for (const c of campos) {
    const ciclo = c.rodizio_ciclo ?? 7;
    const elegiveis = veics.filter((v) => doTipo(c, v.tipo));
    const ids = new Set(elegiveis.map((v) => v.id));
    const meus = atuais.filter((a) => a.campo_id === c.id);
    const sair = meus.filter((a) => !ids.has(a.veiculo_id) || a.slot >= ciclo).map((a) => a.veiculo_id);
    const ficam = new Map(meus.filter((a) => ids.has(a.veiculo_id) && a.slot < ciclo).map((a) => [a.veiculo_id, a.slot]));
    const novos = distribuirRodizio(elegiveis, ficam, ciclo);
    if (sair.length) await db.rodizio_veiculos.deleteMany({ where: { campo_id: c.id, veiculo_id: { in: sair } } });
    if (novos.size) {
      await db.rodizio_veiculos.createMany({
        data: [...novos].map(([veiculo_id, slot]) => ({ campo_id: c.id, veiculo_id, slot, atribuido_em: hoje })),
        skipDuplicates: true,
      });
    }
  }
}

/** O que o veículo ainda deve depois do lançamento; `aguardando`: já abastecido, falta voltar e marcar "Sim". */
export function rodizioRestante(cfg: Pick<Config, 'campos_extras'>, r: RodizioVeiculo | undefined, a: { extras: unknown; fotos_extras: unknown } | undefined) {
  if (!r) return null;
  const fotos = a ? Object.keys(lerFotosExtras(a.fotos_extras)) : [];
  const faltam = camposEmRodizio(cfg).filter((c) => r.devidos[c.id] && !(a && campoConferido(c, (a.extras ?? {}) as Record<string, unknown>, fotos)));
  if (!faltam.length) return null;
  return {
    devidos: Object.fromEntries(faltam.map((c) => [c.id, r.devidos[c.id]])) as DevidosRodizio,
    slots: r.slots,
    // só quem respondeu "Não": sem resposta (ex.: abastecido antes de ligar o rodízio) não entra na lista
    aguardando: a ? faltam.filter((c) => naoFicaPendente(c) && (a.extras as Record<string, unknown> | null)?.[c.id] === false).map((c) => c.id) : [],
  };
}

/** Último movimento ANTES de `dataIso` em que cada veículo teve cada campo conferido: "campo|veiculo" → AAAA-MM-DD. */
export async function ultimasConferencias(campos: CampoExtra[], dataIso: string, veiculoIds?: string[], db: Db = prisma) {
  if (!campos.length) return new Map<string, string>();
  const filtroVeic = veiculoIds ? Prisma.sql`AND a.veiculo_id = ANY(${veiculoIds}::uuid[])` : Prisma.empty;
  const rows = await db.$queryRaw<{ campo_id: string; veiculo_id: string; ultima: Date }[]>`
    SELECT c.campo_id, a.veiculo_id, max(m.data_referencia) AS ultima
    FROM abastecimentos a
    JOIN movimentos m ON m.id = a.movimento_id
    CROSS JOIN unnest(${campos.map((c) => c.id)}::text[], ${campos.map(naoFicaPendente)}::boolean[]) AS c(campo_id, so_sim)
    WHERE m.data_referencia < ${dataIso}::date
      AND CASE WHEN c.so_sim THEN a.extras -> c.campo_id = 'true'::jsonb
               ELSE jsonb_exists(a.extras, c.campo_id) OR jsonb_exists(a.fotos_extras, c.campo_id) END
      ${filtroVeic}
    GROUP BY c.campo_id, a.veiculo_id`;
  return new Map(rows.map((r) => [`${r.campo_id}|${r.veiculo_id}`, isoData(r.ultima)!]));
}

/** Para cada veículo: os campos em rodízio pedidos no movimento de `dataIso` (dia dele ou atrasado) e o dia de cada um. */
export async function rodizioDoMovimento(cfg: Pick<Config, 'campos_extras'>, dataIso: string, veiculoIds?: string[], db: Db = prisma) {
  const out = new Map<string, RodizioVeiculo>();
  const campos = camposEmRodizio(cfg);
  if (!campos.length) return out;
  await garantirRodizio(cfg, db);
  const ids = campos.map((c) => c.id);
  const [linhas, ultimas] = await Promise.all([
    db.rodizio_veiculos.findMany({ where: { campo_id: { in: ids }, ...(veiculoIds ? { veiculo_id: { in: veiculoIds } } : {}) } }),
    ultimasConferencias(campos, dataIso, veiculoIds, db),
  ]);
  for (const l of linhas) {
    const c = campos.find((x) => x.id === l.campo_id)!;
    const r = out.get(l.veiculo_id) ?? { devidos: {}, slots: {} };
    r.slots[c.id] = l.slot;
    const m = devidoNoRodizio(c, { slot: l.slot, atribuido_em: isoData(l.atribuido_em)!, ultima: ultimas.get(`${c.id}|${l.veiculo_id}`) ?? null }, dataIso);
    if (m) r.devidos[c.id] = m;
    out.set(l.veiculo_id, r);
  }
  return out;
}

/**
 * Configuração (já do dia) para um veículo: campos em rodízio só quando são do dia dele ou estão atrasados.
 * `respondidos`: campos que o lançamento já tem (numa correção continuam aparecendo, mesmo que o dia mude).
 */
export async function cfgDoVeiculo<T extends Config>(cfg: T, dataIso: string, veiculoId: string, respondidos: string[] = [], db: Db = prisma) {
  if (!camposEmRodizio(cfg).length) return { cfg, rodizio: null as RodizioVeiculo | null };
  const r = (await rodizioDoMovimento(cfg, dataIso, [veiculoId], db)).get(veiculoId) ?? { devidos: {}, slots: {} };
  const devidos: DevidosRodizio = { ...r.devidos };
  for (const id of respondidos) devidos[id] ??= 'dia';
  return { cfg: aplicarRodizio(cfg, devidos, r.slots), rodizio: { ...r, devidos } };
}
