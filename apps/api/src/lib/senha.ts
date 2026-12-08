import argon2 from 'argon2';
import { randomBytes, createHash } from 'node:crypto';

export const hashSenha = (s: string) => argon2.hash(s, { type: argon2.argon2id });
export const verificarSenha = async (hash: string, s: string) => {
  try {
    return await argon2.verify(hash, s);
  } catch {
    return false;
  }
};
export const novoToken = () => randomBytes(32).toString('base64url');
export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

/** Senha provisória legível (sem caracteres ambíguos). */
export function senhaProvisoria(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const b = randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += chars[b[i] % chars.length];
  return s;
}
