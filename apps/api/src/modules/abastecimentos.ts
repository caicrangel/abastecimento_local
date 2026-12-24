import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { z } from 'zod';
import { abastecimentoConcluirSchema, abastecimentoEditarSchema, abastecimentoSchema, justificativaSchema } from '@cbh/shared';
import { prisma } from '../db';
import { obterConfig } from '../lib/config';
import { erro } from '../lib/erros';
import { caminhoAbsoluto, caminhoThumb, FOTO_MAX_BYTES, lerFotosExtras, validarTipo } from '../lib/fotos';
import { usuarioDe } from '../plugins/auth';
import { concluir, conferir, corrigir, excluir, lancar, serializarAbastecimento, trocarFoto } from '../services/abastecimentos';
import { movimentoAberto } from '../services/movimentos';

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function abastecimentosRotas(app: FastifyInstance) {
  app.post('/api/abastecimentos', async (req, reply) => {
    const u = usuarioDe(req);
    const chave = String(req.headers['idempotency-key'] ?? '');
    if (!uuidRe.test(chave)) throw erro(400, 'VALIDACAO', 'Cabeçalho Idempotency-Key (uuid) obrigatório.');
    if (!req.isMultipart()) throw erro(400, 'VALIDACAO', 'Envie como multipart/form-data (dados + foto).');
    const campos: Record<string, string> = {};
    let foto: { buffer: Buffer } | null = null;
    // fotos dos campos extras chegam como "foto_extra_<id do campo>"
    const fotosExtras: Record<string, Buffer> = {};
    for await (const parte of req.parts({ limits: { fileSize: FOTO_MAX_BYTES, files: 25 } })) {
      if (parte.type === 'file') {
        const buf = await parte.toBuffer();
        if (parte.file.truncated) throw erro(413, 'FOTO_INVALIDA', 'Foto grande demais (máx. 8 MB).');
        if (!buf.length) continue;
        validarTipo(parte.mimetype, buf);
        const extra = /^foto_extra_([a-z0-9_]{1,40})$/.exec(parte.fieldname);
        if (extra) fotosExtras[extra[1]] = buf;
        else foto = { buffer: buf };
      } else {
        campos[parte.fieldname] = String(parte.value ?? '');
      }
    }
    const d = abastecimentoSchema.parse(campos);
    if (d.diesel_l !== null && Number.isNaN(d.diesel_l)) throw erro(400, 'VALIDACAO', 'Diesel inválido.');
    const r = await lancar(u.id, { ...d, client_uuid: chave.toLowerCase() }, foto, fotosExtras);
    return reply.status(r.criado ? 201 : 200).send({ ...r.dados, reenvio: !r.criado, avisos: r.avisos ?? [] });
  });

  app.get('/api/abastecimentos', async (req) => {
    const u = usuarioDe(req);
    const q = z.object({ movimento: z.string().uuid().optional(), usuario: z.string().optional() }).parse(req.query);
    const movId = q.movimento ?? (await movimentoAberto())?.id;
    if (!movId) return { abastecimentos: [], nao_abastecidos: [] };
    const soMeus = u.perfil === 'ABASTECEDOR' || q.usuario === 'me';
    const lista = await prisma.abastecimentos.findMany({
      where: { movimento_id: movId, ...(soMeus ? { usuario_id: u.id } : {}) },
      orderBy: { registrado_em: 'desc' },
      select: { id: true },
    });
    const marcados = await prisma.movimento_veiculos.findMany({
      where: { movimento_id: movId, situacao: 'NAO_ABASTECIDO', ...(soMeus ? { ciencia_por: u.id } : {}) },
      include: { veiculo: { select: { numero_ordem: true } }, motivo: { select: { descricao: true } } },
      orderBy: { ciencia_em: 'desc' },
    });
    const cfg = await obterConfig();
    return {
      janela_correcao_min: cfg.janela_correcao_min,
      abastecimentos: await Promise.all(lista.map((a) => serializarAbastecimento(a.id))),
      nao_abastecidos: marcados.map((m) => ({
        veiculo_id: m.veiculo_id,
        movimento_id: m.movimento_id,
        numero_ordem: m.veiculo.numero_ordem,
        motivo: m.motivo?.descricao,
        observacao: m.observacao,
        ciencia_em: m.ciencia_em,
        ciencia_por: m.ciencia_por,
        lote_id: m.lote_id,
      })),
    };
  });

  app.get<{ Params: { id: string } }>('/api/abastecimentos/:id', async (req) => {
    const u = usuarioDe(req);
    const a = await prisma.abastecimentos.findUnique({ where: { id: req.params.id } });
    if (!a) throw erro(404, 'NAO_ENCONTRADO', 'Lançamento não encontrado.');
    const dados = await serializarAbastecimento(a.id);
    const historico =
      u.perfil !== 'ABASTECEDOR'
        ? await prisma.auditoria.findMany({ where: { entidade: 'abastecimento', entidade_id: a.id }, orderBy: { em: 'desc' } })
        : [];
    const nomes = new Map(
      (await prisma.usuarios.findMany({ where: { id: { in: historico.map((h) => h.usuario_id!).filter(Boolean) } }, select: { id: true, nome: true } })).map((x) => [x.id, x.nome]),
    );
    return { ...dados, historico: historico.map((h) => ({ acao: h.acao, em: h.em, antes: h.antes, depois: h.depois, justificativa: h.justificativa, usuario: nomes.get(h.usuario_id ?? '') ?? null })) };
  });

  app.patch<{ Params: { id: string } }>('/api/abastecimentos/:id', async (req) => {
    const u = usuarioDe(req);
    const d = abastecimentoEditarSchema.parse(req.body);
    const id = await corrigir(req.params.id, u, d);
    return serializarAbastecimento(id);
  });

  // concluir lançamento (veículo laranja): multipart com os campos que faltaram (+ foto, se faltou)
  app.post<{ Params: { id: string } }>('/api/abastecimentos/:id/concluir', async (req) => {
    const u = usuarioDe(req);
    if (!req.isMultipart()) throw erro(400, 'VALIDACAO', 'Envie como multipart/form-data.');
    const campos: Record<string, string> = {};
    let foto: { buffer: Buffer } | null = null;
    const fotosExtras: Record<string, Buffer> = {};
    for await (const parte of req.parts({ limits: { fileSize: FOTO_MAX_BYTES, files: 6 } })) {
      if (parte.type === 'file') {
        const buf = await parte.toBuffer();
        if (parte.file.truncated) throw erro(413, 'FOTO_INVALIDA', 'Foto grande demais (máx. 8 MB).');
        if (buf.length) {
          validarTipo(parte.mimetype, buf);
          const extra = /^foto_extra_([a-z0-9_]{1,40})$/.exec(parte.fieldname);
          if (extra) fotosExtras[extra[1]] = buf;
          else foto = { buffer: buf };
        }
      } else {
        campos[parte.fieldname] = String(parte.value ?? '');
      }
    }
    const d = abastecimentoConcluirSchema.parse(campos);
    const r = await concluir(req.params.id, u, d, foto, fotosExtras);
    return { ...(await serializarAbastecimento(r.id)), avisos: r.avisos };
  });

  // conferência que ficou no "Não" (rodízio): voltou no veículo e conferiu. Multipart: campo + foto, se o campo exige
  app.post<{ Params: { id: string } }>('/api/abastecimentos/:id/conferir', async (req) => {
    const u = usuarioDe(req);
    if (!uuidRe.test(req.params.id)) throw erro(404, 'NAO_ENCONTRADO', 'Lançamento não encontrado.');
    if (!req.isMultipart()) throw erro(400, 'VALIDACAO', 'Envie como multipart/form-data.');
    let campo = '';
    let foto: Buffer | null = null;
    for await (const parte of req.parts({ limits: { fileSize: FOTO_MAX_BYTES, files: 1 } })) {
      if (parte.type === 'file') {
        const buf = await parte.toBuffer();
        if (parte.file.truncated) throw erro(413, 'FOTO_INVALIDA', 'Foto grande demais (máx. 8 MB).');
        if (buf.length) {
          validarTipo(parte.mimetype, buf);
          foto = buf;
        }
      } else if (parte.fieldname === 'campo') campo = String(parte.value ?? '');
    }
    return serializarAbastecimento(await conferir(req.params.id, u, campo, foto));
  });

  // troca da foto do odômetro (multipart: foto + justificativa opcional)
  // ?campo=<id>: troca a foto de um campo extra em vez da do odômetro
  app.put<{ Params: { id: string }; Querystring: { campo?: string } }>('/api/abastecimentos/:id/foto', async (req) => {
    const u = usuarioDe(req);
    const campo = req.query.campo && /^[a-z0-9_]{1,40}$/.test(req.query.campo) ? req.query.campo : null;
    if (!req.isMultipart()) throw erro(400, 'VALIDACAO', 'Envie a foto como multipart/form-data.');
    let foto: Buffer | null = null;
    let justificativa: string | null = null;
    for await (const parte of req.parts({ limits: { fileSize: FOTO_MAX_BYTES, files: 1 } })) {
      if (parte.type === 'file') {
        const buf = await parte.toBuffer();
        if (parte.file.truncated) throw erro(413, 'FOTO_INVALIDA', 'Foto grande demais (máx. 8 MB).');
        if (buf.length) {
          validarTipo(parte.mimetype, buf);
          foto = buf;
        }
      } else if (parte.fieldname === 'justificativa') {
        justificativa = String(parte.value ?? '').slice(0, 500);
      }
    }
    if (!foto) throw erro(400, 'VALIDACAO', 'Tire a nova foto.', { campos: { foto: 'Obrigatória' } });
    const id = await trocarFoto(req.params.id, u, foto, justificativa, campo);
    return serializarAbastecimento(id);
  });

  app.delete<{ Params: { id: string } }>('/api/abastecimentos/:id', { config: { admin: true } }, async (req) => {
    const u = usuarioDe(req);
    const { justificativa } = justificativaSchema.parse(req.body ?? {});
    return excluir(req.params.id, u.id, justificativa);
  });

  // Fotos só por rota autenticada (qualquer perfil logado)
  // ?campo=<id>: foto de um campo extra
  app.get<{ Params: { id: string }; Querystring: { thumb?: string; campo?: string } }>('/api/fotos/:id', async (req, reply) => {
    if (!uuidRe.test(req.params.id)) throw erro(404, 'NAO_ENCONTRADO', 'Foto não encontrada.');
    const a = await prisma.abastecimentos.findUnique({ where: { id: req.params.id }, select: { foto_path: true, fotos_extras: true } });
    const caminho = !a ? null : req.query.campo ? lerFotosExtras(a.fotos_extras)[req.query.campo]?.path ?? null : a.foto_path;
    if (!caminho || caminho === 'REMOVIDA') throw erro(404, 'NAO_ENCONTRADO', 'Foto não disponível (removida pela retenção).');
    const rel = req.query.thumb === '1' ? caminhoThumb(caminho) : caminho;
    const abs = caminhoAbsoluto(rel);
    try {
      await stat(abs);
    } catch {
      throw erro(404, 'NAO_ENCONTRADO', 'Arquivo da foto não encontrado.');
    }
    // no-store: a foto não fica no disco do aparelho (nada a apagar ao sair; o "sair" fica imediato)
    const etag = `"${createHash('sha1').update(rel).digest('hex').slice(0, 20)}"`;
    reply.header('Cache-Control', 'private, no-store');
    reply.header('ETag', etag);
    if (req.headers['if-none-match'] === etag) return reply.status(304).send();
    reply.type('image/jpeg');
    return reply.send(createReadStream(abs));
  });
}
