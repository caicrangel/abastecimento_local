import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { configParcialSchema, configPublica, configSchema, mesclarConfig, motivoSchema, COLUNAS_R2, type Config } from '@cbh/shared';
import type { Prisma } from '@prisma/client';
import { garantirRodizio } from '../services/rodizio';
import { hojeLocal } from '../services/movimentos';
import { prisma } from '../db';
import { auditar } from '../lib/auditoria';
import { invalidarConfig, obterConfig, padraoConfig } from '../lib/config';
import { erro, isUniqueViolation } from '../lib/erros';
import { usuarioDe } from '../plugins/auth';
import { colunasDinamicasR2 } from './relatorios';

const LOGO = '_logo:';
const LOGO_MAX_BYTES = 600 * 1024;

/** Confere pelos primeiros bytes (não pelo que o navegador disse). */
function tipoImagem(b: Buffer): string | null {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

async function motivosAtivos() {
  return prisma.motivos_nao_abastecimento.findMany({ where: { ativo: true, sistema: false }, orderBy: [{ ordem: 'asc' }, { descricao: 'asc' }] });
}

export async function configuracoesRotas(app: FastifyInstance) {
  const admin = { config: { admin: true } };

  // Aparência é pública (tela de login usa nome do app, cores e tema)
  app.get('/api/configuracoes/aparencia', { config: { publico: true } }, async () => (await obterConfig()).aparencia);

  // Logo: guardada no banco (chave _logo:<id>); o id muda a cada imagem, então pode ficar em cache para sempre
  app.get('/api/configuracoes/logo/:id', { config: { publico: true } }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!/^[a-f0-9]{16}$/.test(id)) throw erro(404, 'NAO_ENCONTRADO', 'Logo não encontrada.');
    const l = await prisma.configuracoes.findUnique({ where: { chave: LOGO + id } });
    if (!l) throw erro(404, 'NAO_ENCONTRADO', 'Logo não encontrada.');
    const v = l.valor as { mime: string; dados: string };
    return reply
      .header('content-type', v.mime)
      .header('cache-control', 'public, max-age=31536000, immutable')
      .header('x-content-type-options', 'nosniff')
      .send(Buffer.from(v.dados, 'base64'));
  });

  // Envia a imagem (data URL). Só vale para todos depois de salvar a aparência com o id devolvido.
  app.post('/api/configuracoes/logo', admin, async (req) => {
    const eu = usuarioDe(req);
    const { dados } = z.object({ dados: z.string().max(1_200_000) }).parse(req.body);
    const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dados);
    if (!m) throw erro(400, 'VALIDACAO', 'Envie uma imagem PNG, JPG ou WebP.');
    const buf = Buffer.from(m[2], 'base64');
    const mime = tipoImagem(buf);
    if (!mime) throw erro(400, 'VALIDACAO', 'Envie uma imagem PNG, JPG ou WebP.');
    if (buf.length > LOGO_MAX_BYTES) throw erro(400, 'VALIDACAO', 'A logo passou de 600 KB. Use uma imagem menor.');
    const id = createHash('sha256').update(buf).digest('hex').slice(0, 16);
    const valor = { mime, dados: buf.toString('base64') };
    await prisma.configuracoes.upsert({ where: { chave: LOGO + id }, create: { chave: LOGO + id, valor, atualizado_por: eu.id }, update: {} });
    return { id };
  });

  app.get('/api/configuracoes/publico', async () => {
    const c = await obterConfig();
    return { ...configPublica(c), motivos: (await motivosAtivos()).map((m) => ({ id: m.id, descricao: m.descricao })) };
  });

  app.get('/api/configuracoes', admin, async () => {
    const c = await obterConfig();
    const salvas = await prisma.configuracoes.findMany({ select: { chave: true, atualizado_em: true } });
    return { config: c, padrao: padraoConfig(), colunas_r2: [...COLUNAS_R2, ...colunasDinamicasR2(c).map(({ campo, titulo }) => ({ campo, titulo }))], personalizadas: salvas.map((s) => s.chave).filter((k) => !k.startsWith('_')) };
  });

  app.put('/api/configuracoes', admin, async (req) => {
    const eu = usuarioDe(req);
    const parcial = configParcialSchema.parse(req.body);
    const atual = await obterConfig();
    const nova = configSchema.parse(mesclarConfig(atual, parcial as Partial<Config>));
    if (nova.at_dias_atencao > nova.at_dias_critico) throw erro(400, 'VALIDACAO', 'Dias de atenção (AT) deve ser menor ou igual ao crítico.');
    const chaves = Object.keys(parcial) as (keyof Config)[];
    // rodízio: começa (sem atrasados) no dia em que é ligado ou em que o ciclo muda; aí a frota é redividida
    const refazerRodizio: string[] = [];
    if (chaves.includes('campos_extras')) {
      const hoje = hojeLocal();
      nova.campos_extras = nova.campos_extras.map((c) => {
        const antes = atual.campos_extras.find((x) => x.id === c.id);
        if (c.frequencia !== 'rodizio') return { ...c, rodizio_inicio: null };
        const novo = !antes || antes.frequencia !== 'rodizio' || antes.rodizio_ciclo !== c.rodizio_ciclo;
        if (novo) refazerRodizio.push(c.id);
        return { ...c, rodizio_inicio: novo ? hoje : antes.rodizio_inicio ?? hoje };
      });
      // campos que saíram do rodízio (ou foram apagados) também perdem a divisão
      for (const a of atual.campos_extras) if (a.frequencia === 'rodizio' && !nova.campos_extras.some((c) => c.id === a.id && c.frequencia === 'rodizio')) refazerRodizio.push(a.id);
    }
    if (nova.aparencia.logo && !(await prisma.configuracoes.findUnique({ where: { chave: LOGO + nova.aparencia.logo }, select: { chave: true } }))) {
      throw erro(400, 'VALIDACAO', 'A logo não foi encontrada. Envie a imagem de novo.');
    }
    await prisma.$transaction(async (tx) => {
      // logos enviadas e não usadas (ou trocadas) saem do banco
      if (chaves.includes('aparencia')) {
        await tx.configuracoes.deleteMany({ where: { chave: { startsWith: LOGO, ...(nova.aparencia.logo ? { not: LOGO + nova.aparencia.logo } : {}) } } });
      }
      if (refazerRodizio.length) await tx.rodizio_veiculos.deleteMany({ where: { campo_id: { in: refazerRodizio } } });
      for (const k of chaves) {
        const valor = nova[k] as unknown as Prisma.InputJsonValue;
        await tx.configuracoes.upsert({ where: { chave: k }, create: { chave: k, valor, atualizado_por: eu.id }, update: { valor, atualizado_por: eu.id } });
      }
      await auditar(tx, {
        entidade: 'configuracao',
        acao: 'ALTERAR',
        antes: Object.fromEntries(chaves.map((k) => [k, atual[k]])),
        depois: Object.fromEntries(chaves.map((k) => [k, nova[k]])),
        usuario_id: eu.id,
      });
    });
    invalidarConfig();
    const cfg = await obterConfig();
    await garantirRodizio(cfg);
    return { config: cfg };
  });

  app.post('/api/configuracoes/restaurar', admin, async (req) => {
    const eu = usuarioDe(req);
    const { chaves } = z.object({ chaves: z.array(z.string()).min(1) }).parse(req.body);
    await prisma.configuracoes.deleteMany({ where: { chave: { in: chaves.filter((k) => !k.startsWith('_')) } } });
    if (chaves.includes('aparencia')) await prisma.configuracoes.deleteMany({ where: { chave: { startsWith: LOGO } } });
    if (chaves.includes('campos_extras')) await prisma.rodizio_veiculos.deleteMany({});
    await auditar(prisma, { entidade: 'configuracao', acao: 'RESTAURAR_PADRAO', depois: { chaves }, usuario_id: eu.id });
    invalidarConfig();
    return { config: await obterConfig() };
  });

  // ---- motivos de não abastecimento (editáveis)
  app.get('/api/motivos', async (req) => {
    const todos = (req.query as { todos?: string }).todos === '1' && req.usuario?.perfil === 'ADMIN';
    const lista = todos
      ? await prisma.motivos_nao_abastecimento.findMany({ where: { sistema: false }, orderBy: [{ ordem: 'asc' }, { descricao: 'asc' }] })
      : await motivosAtivos();
    const usos = await prisma.movimento_veiculos.groupBy({ by: ['motivo_id'], _count: { _all: true } });
    const uso = new Map(usos.map((u) => [u.motivo_id, u._count._all]));
    return lista.map((m) => ({ ...m, usos: uso.get(m.id) ?? 0 }));
  });

  app.post('/api/motivos', admin, async (req, reply) => {
    const eu = usuarioDe(req);
    const d = motivoSchema.parse(req.body);
    const max = await prisma.motivos_nao_abastecimento.aggregate({ _max: { ordem: true }, where: { sistema: false } });
    try {
      const m = await prisma.motivos_nao_abastecimento.create({ data: { descricao: d.descricao, ativo: d.ativo ?? true, ordem: d.ordem ?? (max._max.ordem ?? 0) + 1 } });
      await auditar(prisma, { entidade: 'motivo', entidade_id: m.id, acao: 'CRIAR', depois: m, usuario_id: eu.id });
      return reply.status(201).send(m);
    } catch (e) {
      if (isUniqueViolation(e)) throw erro(409, 'CONFLITO', 'Já existe um motivo com essa descrição.');
      throw e;
    }
  });

  app.patch<{ Params: { id: string } }>('/api/motivos/:id', admin, async (req) => {
    const eu = usuarioDe(req);
    const d = motivoSchema.partial().parse(req.body);
    const antes = await prisma.motivos_nao_abastecimento.findUnique({ where: { id: req.params.id } });
    if (!antes || antes.sistema) throw erro(404, 'NAO_ENCONTRADO', 'Motivo não encontrado.');
    try {
      const m = await prisma.motivos_nao_abastecimento.update({ where: { id: antes.id }, data: d });
      await auditar(prisma, { entidade: 'motivo', entidade_id: m.id, acao: 'EDITAR', antes, depois: m, usuario_id: eu.id });
      return m;
    } catch (e) {
      if (isUniqueViolation(e)) throw erro(409, 'CONFLITO', 'Já existe um motivo com essa descrição.');
      throw e;
    }
  });

  app.delete<{ Params: { id: string } }>('/api/motivos/:id', admin, async (req) => {
    const eu = usuarioDe(req);
    const m = await prisma.motivos_nao_abastecimento.findUnique({ where: { id: req.params.id } });
    if (!m || m.sistema) throw erro(404, 'NAO_ENCONTRADO', 'Motivo não encontrado.');
    const usos = await prisma.movimento_veiculos.count({ where: { motivo_id: m.id } });
    if (usos) throw erro(409, 'CONFLITO', 'Motivo já usado em marcações: desative em vez de excluir.');
    await prisma.motivos_nao_abastecimento.delete({ where: { id: m.id } });
    await auditar(prisma, { entidade: 'motivo', entidade_id: m.id, acao: 'EXCLUIR', antes: m, usuario_id: eu.id });
    return { ok: true };
  });

  // ---- sistema / auditoria (aba Configurações)
  app.get('/api/sistema', admin, async () => {
    const [usuarios, veiculos, movimentos, abastecimentos, fotos, tamanho] = await Promise.all([
      prisma.usuarios.count({ where: { ativo: true } }),
      prisma.veiculos.count({ where: { ativo: true } }),
      prisma.movimentos.count(),
      prisma.abastecimentos.count(),
      prisma.abastecimentos.aggregate({ _sum: { foto_bytes: true }, where: { foto_path: { not: 'REMOVIDA' } } }),
      prisma.$queryRaw<{ tamanho: string }[]>`SELECT pg_size_pretty(pg_database_size(current_database())) AS tamanho`,
    ]);
    return {
      versao: process.env.npm_package_version ?? '1.0.0',
      node: process.version,
      fuso: process.env.TZ,
      agora: new Date(),
      contagens: { usuarios, veiculos, movimentos, abastecimentos },
      fotos_bytes: fotos._sum.foto_bytes ?? 0,
      banco_tamanho: tamanho[0]?.tamanho,
    };
  });

  app.get('/api/auditoria', admin, async (req) => {
    const q = z.object({ entidade: z.string().optional(), limite: z.coerce.number().int().min(1).max(500).default(100) }).parse(req.query);
    const lista = await prisma.auditoria.findMany({ where: q.entidade ? { entidade: q.entidade } : {}, orderBy: { em: 'desc' }, take: q.limite });
    const nomes = new Map(
      (await prisma.usuarios.findMany({ where: { id: { in: lista.map((l) => l.usuario_id!).filter(Boolean) } }, select: { id: true, nome: true } })).map((u) => [u.id, u.nome]),
    );
    return lista.map((l) => ({ ...l, id: Number(l.id), usuario: nomes.get(l.usuario_id ?? '') ?? (l.usuario_id ? '?' : 'Sistema') }));
  });
}
