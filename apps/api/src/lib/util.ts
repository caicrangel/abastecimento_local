import type { Prisma } from '@prisma/client';

export const num = (v: Prisma.Decimal | number | bigint | null | undefined): number | null =>
  v === null || v === undefined ? null : Number(v);

/** Date (coluna DATE, meia-noite UTC) → "YYYY-MM-DD" */
export const isoData = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);
/** "YYYY-MM-DD" → Date para coluna DATE */
export const dataDB = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

export function ordenarNumero<T extends { numero_ordem: string }>(lista: T[]): T[] {
  return lista.sort((a, b) => a.numero_ordem.localeCompare(b.numero_ordem, 'pt-BR', { numeric: true }));
}
