import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { construirApp } from '../src/app';
import { prisma } from '../src/db';
import { hashSenha } from '../src/lib/senha';
import { invalidarConfig } from '../src/lib/config';
import { _resetRateLimit } from '../src/plugins/auth';

export { prisma };

export async function novoApp() {
  return construirApp({ logger: false });
}

export async function limparBanco() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE abastecimentos, movimento_veiculos, movimentos, veiculos, sessoes, auditoria, configuracoes, usuarios RESTART IDENTITY CASCADE',
  );
  invalidarConfig();
  _resetRateLimit();
}

export async function criarUsuario(login: string, perfil: 'ADMIN' | 'ABASTECEDOR' | 'CONFERENTE', opts: { trocar?: boolean; ativo?: boolean; nome?: string } = {}) {
  return prisma.usuarios.create({
    data: { login, nome: opts.nome ?? login[0].toUpperCase() + login.slice(1), perfil, senha_hash: await hashSenha('senha123'), trocar_senha: opts.trocar ?? false, ativo: opts.ativo ?? true },
  });
}

export async function entrar(app: FastifyInstance, login: string, senha = 'senha123') {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { login, senha } });
  const c = r.cookies.find((x) => x.name === 'cbh_sessao');
  return { res: r, cookie: c ? `cbh_sessao=${c.value}` : '' };
}

export async function criarVeiculos(n: number, extra: Partial<{ tanque: number; diario: boolean }> = {}) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    out.push(
      await prisma.veiculos.create({
        data: {
          numero_ordem: String(30100 + i),
          tipo: 'ONIBUS',
          tanque_diesel_l: extra.tanque ?? 300,
          tanque_arla_l: 40,
          usa_roleta: true,
          usa_arla: true,
          abastecimento_diario_obrigatorio: extra.diario ?? false,
          controla_pendencia: true,
        },
      }),
    );
  }
  return out;
}

let fotoCache: Buffer | null = null;
export async function fotoJpeg() {
  fotoCache ??= await sharp({ create: { width: 320, height: 200, channels: 3, background: '#556677' } }).jpeg().toBuffer();
  return fotoCache;
}

export function multipart(campos: Record<string, string | number | boolean>, foto?: Buffer, outras: Record<string, Buffer> = {}) {
  const b = '----cbh' + randomUUID();
  const partes: Buffer[] = [];
  for (const [k, v] of Object.entries(campos)) {
    partes.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (foto) {
    partes.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="foto"; filename="odometro.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`));
    partes.push(foto, Buffer.from('\r\n'));
  }
  for (const [nome, buf] of Object.entries(outras)) {
    partes.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${nome}"; filename="${nome}.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`));
    partes.push(buf, Buffer.from('\r\n'));
  }
  partes.push(Buffer.from(`--${b}--\r\n`));
  return { payload: Buffer.concat(partes), headers: { 'content-type': `multipart/form-data; boundary=${b}` } };
}

export async function lancar(
  app: FastifyInstance,
  cookie: string,
  campos: Record<string, string | number | boolean>,
  chave: string = randomUUID(),
) {
  const m = multipart(campos, await fotoJpeg());
  return app.inject({ method: 'POST', url: '/api/abastecimentos', payload: m.payload, headers: { ...m.headers, cookie, 'idempotency-key': chave } });
}
