export const FUSO_PADRAO = 'America/Sao_Paulo';

export interface PartesLocais {
  ano: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
}

/** Partes da data/hora no fuso informado (sem depender do fuso do servidor). */
export function partesLocais(data: Date, fuso = FUSO_PADRAO): PartesLocais {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(data)) p[part.type] = part.value;
  return {
    ano: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    hora: Number(p.hour),
    minuto: Number(p.minute),
  };
}

/** "HH:MM" → minutos desde 00:00 */
export function minutosDoDia(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) throw new Error(`Hora inválida: ${hhmm}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

/** Soma dias a uma data ISO (YYYY-MM-DD) sem problemas de fuso. */
export function somarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d + dias));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function dataLocalISO(data: Date, fuso = FUSO_PADRAO): string {
  const p = partesLocais(data, fuso);
  return `${p.ano}-${pad(p.mes)}-${pad(p.dia)}`;
}

/**
 * RN-01 / RN-14: data de referência do movimento.
 * Hoje se a hora local for ≥ horaFim (padrão 06:00); senão, ontem.
 */
export function dataReferencia(agora: Date, horaFim = '06:00', fuso = FUSO_PADRAO): string {
  const p = partesLocais(agora, fuso);
  const hoje = `${p.ano}-${pad(p.mes)}-${pad(p.dia)}`;
  const min = p.hora * 60 + p.minuto;
  return min >= minutosDoDia(horaFim) ? hoje : somarDias(hoje, -1);
}

/**
 * Momento em que o movimento de `dataRef` atinge o fim do turno (dia seguinte às horaFim).
 * Usado no fechamento automático: retorna true se `agora` já passou desse ponto.
 */
export function turnoEncerrado(dataRef: string, agora: Date, horaFim = '06:00', fuso = FUSO_PADRAO): boolean {
  return dataReferencia(agora, horaFim, fuso) > dataRef;
}

/** Diferença em dias inteiros entre duas datas ISO (b - a). */
export function diasEntre(aIso: string, bIso: string): number {
  const [a1, a2, a3] = aIso.split('-').map(Number);
  const [b1, b2, b3] = bIso.split('-').map(Number);
  return Math.round((Date.UTC(b1, b2 - 1, b3) - Date.UTC(a1, a2 - 1, a3)) / 86_400_000);
}

/** "2026-12-08" → "08/12" ou "08/12/2026" */
export function formatDataBR(iso: string | null | undefined, comAno = false): string {
  if (!iso) return '—';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return comAno ? `${d}/${m}/${a}` : `${d}/${m}`;
}

export function formatHoraBR(data: Date | string | null | undefined, fuso = FUSO_PADRAO): string {
  if (!data) return '—';
  const d = typeof data === 'string' ? new Date(data) : data;
  return new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}

export function formatDataHoraBR(data: Date | string | null | undefined, fuso = FUSO_PADRAO): string {
  if (!data) return '—';
  const d = typeof data === 'string' ? new Date(data) : data;
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: fuso,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}
