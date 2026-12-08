import type { CodigoErro } from '@cbh/shared';

export class AppError extends Error {
  constructor(
    public status: number,
    public codigo: CodigoErro,
    mensagem: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(mensagem);
  }
}

export const erro = (status: number, codigo: CodigoErro, mensagem: string, extra: Record<string, unknown> = {}) =>
  new AppError(status, codigo, mensagem, extra);

export function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002';
}
