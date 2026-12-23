import { DIAS_SEMANA_NOME, type CampoExtra } from './extras';
import { somarDias } from './datas';

/**
 * Rodízio de um campo criado (ex.: "Conferir água"): a frota é dividida por igual entre os dias do ciclo
 * e cada veículo tem o seu dia (slot). No dia dele o campo é pedido; se ele não passar, com a repescagem
 * ligada o campo é pedido no próximo lançamento (atrasado) até ser respondido — depois ele volta ao dia fixo.
 * Vale o dia do movimento, como nos dias da semana.
 */
export type MotivoRodizio = 'dia' | 'atrasado';
export type DevidosRodizio = Record<string, MotivoRodizio>;

const DIA_MS = 86_400_000;
const diasEpoca = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DIA_MS);

export function ehRodizio(c: Pick<CampoExtra, 'frequencia'>): boolean {
  return c.frequencia === 'rodizio';
}

/** Posição da data no ciclo. Com ciclo 7, é o dia da semana (0 = domingo). */
export function slotDoDia(dataIso: string, ciclo: number): number {
  // 01/01/1970 foi quinta (4): soma 4 para o ciclo de 7 coincidir com o dia da semana
  return (((diasEpoca(dataIso) + 4) % ciclo) + ciclo) % ciclo;
}

/** "sábado" (ciclo de 7) ou "dia 3 de 10". */
export function nomeSlot(slot: number, ciclo: number): string {
  return ciclo === 7 ? DIAS_SEMANA_NOME[slot] : `dia ${slot + 1} de ${ciclo}`;
}

/** Data (AAAA-MM-DD) mais recente, até `dataIso`, que cai no slot. */
export function ultimaDataDoSlot(dataIso: string, slot: number, ciclo: number): string {
  return somarDias(dataIso, -((slotDoDia(dataIso, ciclo) - slot + ciclo) % ciclo));
}

export interface SituacaoRodizio {
  slot: number;
  /** quando o veículo entrou no rodízio (AAAA-MM-DD) */
  atribuido_em: string;
  /** último movimento ANTES do atual em que o campo foi respondido (AAAA-MM-DD) */
  ultima: string | null;
}

/** O campo é pedido para o veículo no movimento de `dataIso`? Devolve o motivo ou null. */
export function devidoNoRodizio(
  c: Pick<CampoExtra, 'rodizio_ciclo' | 'rodizio_repescagem' | 'rodizio_inicio'>,
  s: SituacaoRodizio,
  dataIso: string,
): MotivoRodizio | null {
  const ciclo = c.rodizio_ciclo ?? 7;
  if (s.slot < 0 || s.slot >= ciclo) return null;
  if (slotDoDia(dataIso, ciclo) === s.slot) return 'dia';
  if (c.rodizio_repescagem === false) return null;
  const esperado = ultimaDataDoSlot(dataIso, s.slot, ciclo);
  const inicio = [c.rodizio_inicio ?? esperado, s.atribuido_em].sort().pop()!;
  if (esperado < inicio) return null;
  return !s.ultima || s.ultima < esperado ? 'atrasado' : null;
}

/**
 * Configuração para um veículo: campos em rodízio que não são do dia dele ficam desligados;
 * os atrasados ganham o aviso na dica. Aplique depois de configDoDia.
 */
export function aplicarRodizio<T extends { campos_extras?: CampoExtra[] }>(cfg: T, devidos: DevidosRodizio | null | undefined, slots?: Record<string, number>): T {
  if (!cfg.campos_extras?.some(ehRodizio)) return cfg;
  return {
    ...cfg,
    campos_extras: cfg.campos_extras.map((c) => {
      if (!ehRodizio(c)) return c;
      const m = devidos?.[c.id];
      if (!m) return { ...c, ativo: false };
      if (m === 'atrasado') {
        const s = slots?.[c.id];
        const era = s !== undefined ? ` (era de ${nomeSlot(s, c.rodizio_ciclo ?? 7)})` : '';
        return { ...c, dica: [`Conferência atrasada${era}.`, c.dica].filter(Boolean).join(' ') };
      }
      return c;
    }),
  };
}

export interface VeiculoRodizio {
  id: string;
  tipo: string;
  numero_ordem: string;
}

/**
 * Divide os veículos por igual entre os slots do ciclo, equilibrando também por tipo (ônibus, apoio, máquina).
 * `atuais` são os que já têm dia (mantidos); devolve só os novos { id → slot }.
 */
export function distribuirRodizio(veiculos: VeiculoRodizio[], atuais: Map<string, number>, ciclo: number): Map<string, number> {
  const total = Array<number>(ciclo).fill(0);
  const porTipo = new Map<string, number[]>();
  const contTipo = (t: string) => {
    if (!porTipo.has(t)) porTipo.set(t, Array<number>(ciclo).fill(0));
    return porTipo.get(t)!;
  };
  for (const v of veiculos) {
    const s = atuais.get(v.id);
    if (s === undefined || s < 0 || s >= ciclo) continue;
    total[s]++;
    contTipo(v.tipo)[s]++;
  }
  const novos = new Map<string, number>();
  const faltam = veiculos
    .filter((v) => {
      const s = atuais.get(v.id);
      return s === undefined || s < 0 || s >= ciclo;
    })
    .sort((a, b) => a.tipo.localeCompare(b.tipo) || a.numero_ordem.localeCompare(b.numero_ordem, 'pt-BR', { numeric: true }));
  for (const v of faltam) {
    const t = contTipo(v.tipo);
    let melhor = 0;
    for (let s = 1; s < ciclo; s++) if (t[s] < t[melhor] || (t[s] === t[melhor] && total[s] < total[melhor])) melhor = s;
    novos.set(v.id, melhor);
    t[melhor]++;
    total[melhor]++;
  }
  return novos;
}
