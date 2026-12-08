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

// ------------------------------------------------------------------ filtros com data e hora

/** "YYYY-MM-DD" ou "YYYY-MM-DDTHH:mm" (hora local, como sai do campo datetime-local) */
export const RE_DATA_OU_DATAHORA = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/;

export const temHora = (v: string | null | undefined) => !!v && v.includes('T');

/** Parte da data de um filtro ("2026-12-07T17:00" → "2026-12-07"). */
export const soData = (v: string) => v.slice(0, 10);

/**
 * Data/hora local (no fuso informado) → instante. "2026-12-07T17:00" em São Paulo → 2026-12-07T20:00Z.
 * Sem depender do fuso do servidor nem do navegador.
 */
export function instanteLocal(local: string, fuso = FUSO_PADRAO): Date {
  const [d, h = '00:00'] = local.split('T');
  const [a, m, dia] = d.split('-').map(Number);
  const [hh, mm, ss = 0] = h.split(':').map(Number);
  const alvo = Date.UTC(a, m - 1, dia, hh, mm, ss);
  let t = alvo;
  // duas passadas bastam para acertar o deslocamento do fuso (inclusive em troca de horário)
  for (let i = 0; i < 2; i++) {
    const p = partesLocais(new Date(t), fuso);
    const visto = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, new Date(t).getUTCSeconds());
    t += alvo - visto;
  }
  return new Date(t);
}

/** Início/fim de um filtro: só data → 00:00 / 23:59:59.999 do dia; com hora → a própria hora. */
export function limitesFiltro(de: string, ate: string, fuso = FUSO_PADRAO) {
  return {
    inicio: instanteLocal(temHora(de) ? de : `${de}T00:00`, fuso),
    fim: new Date(instanteLocal(temHora(ate) ? ate : `${ate}T23:59`, fuso).getTime() + 59_999),
  };
}

/** "07/12/2026 17:00" ou "07/12/2026" (o que veio no filtro). */
export function formatFiltroBR(v: string): string {
  const d = formatDataBR(soData(v), true);
  return temHora(v) ? `${d} ${v.slice(11, 16)}` : d;
}
