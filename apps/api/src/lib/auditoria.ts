import type { Prisma } from '@prisma/client';
import type { Tx } from '../db';

function limpar(v: unknown): Prisma.InputJsonValue | undefined {
  if (v === undefined || v === null) return undefined;
  return JSON.parse(
    JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? Number(x) : x)),
  ) as Prisma.InputJsonValue;
}

export async function auditar(
  tx: Tx,
  a: {
    entidade: string;
    entidade_id?: string | null;
    acao: string;
    antes?: unknown;
    depois?: unknown;
    justificativa?: string | null;
    usuario_id?: string | null;
  },
) {
  await tx.auditoria.create({
    data: {
      entidade: a.entidade,
      entidade_id: a.entidade_id ?? null,
      acao: a.acao,
      antes: limpar(a.antes),
      depois: limpar(a.depois),
      justificativa: a.justificativa ?? null,
      usuario_id: a.usuario_id ?? null,
    },
  });
}
