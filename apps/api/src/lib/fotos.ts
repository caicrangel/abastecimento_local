import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { partesLocais } from '@cbh/shared';
import { env } from '../env';
import { erro } from './erros';

const TIPOS = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
export const FOTO_MAX_BYTES = 8 * 1024 * 1024;

/** Confere a assinatura (magic bytes) além do Content-Type. */
export function assinaturaValida(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true; // JPEG
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return true; // PNG
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return true; // WebP
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const marca = buf.toString('ascii', 8, 12);
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis'].includes(marca)) return true; // HEIC
  }
  return false;
}

export function validarTipo(mimetype: string, buf: Buffer) {
  if (!TIPOS.includes(mimetype.toLowerCase()) || !assinaturaValida(buf)) {
    throw erro(415, 'FOTO_INVALIDA', 'Envie uma foto (JPEG, PNG, WebP ou HEIC).');
  }
}

export const caminhoAbsoluto = (rel: string) => path.join(env.FOTOS_DIR, rel);
export const caminhoThumb = (rel: string) => rel.replace(/\.jpg$/, '.thumb.jpg');

/** Reencoda para JPEG (máx. 1600 px) e gera miniatura de 240 px. Retorna o caminho relativo. */
export async function salvarFoto(buf: Buffer, numeroOrdem: string, agora = new Date()) {
  const p = partesLocais(agora, env.TZ);
  const pasta = path.join(String(p.ano), String(p.mes).padStart(2, '0'), String(p.dia).padStart(2, '0'));
  const nome = `${numeroOrdem.replace(/[^0-9A-Za-z-]/g, '')}_${randomUUID()}.jpg`;
  const rel = path.join(pasta, nome);
  let principal: Buffer;
  let thumb: Buffer;
  try {
    const base = sharp(buf, { failOn: 'none' }).rotate();
    principal = await base.clone().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 75, mozjpeg: true }).toBuffer();
    thumb = await sharp(principal).resize({ width: 240, height: 240, fit: 'inside' }).jpeg({ quality: 65 }).toBuffer();
  } catch {
    throw erro(422, 'FOTO_INVALIDA', 'Não foi possível ler a foto. Tire outra.');
  }
  await mkdir(caminhoAbsoluto(pasta), { recursive: true });
  await writeFile(caminhoAbsoluto(rel), principal);
  await writeFile(caminhoAbsoluto(caminhoThumb(rel)), thumb);
  return { rel, bytes: principal.length };
}

export async function apagarFoto(rel: string) {
  if (!rel || rel === 'REMOVIDA') return;
  await unlink(caminhoAbsoluto(rel)).catch(() => undefined);
  await unlink(caminhoAbsoluto(caminhoThumb(rel))).catch(() => undefined);
}

/** Fotos dos campos extras gravadas no lançamento: { id_do_campo: { path, bytes } }. */
export type FotosExtras = Record<string, { path: string; bytes: number }>;

export function lerFotosExtras(v: unknown): FotosExtras {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as FotosExtras) : {};
}

/** Caminhos que ainda estão no disco. */
export function caminhosFotosExtras(v: unknown): string[] {
  return Object.values(lerFotosExtras(v)).map((f) => f.path).filter((p) => p && p !== 'REMOVIDA');
}
