import type { FastifyInstance } from 'fastify';
import { obterConfig } from '../lib/config';
import { z } from 'zod';
import { justificativaSchema, limitesFiltro, loteSchema, marcacaoSchema, RE_DATA_OU_DATAHORA, SITUACOES, temHora, pedeCampo } from '@cbh/shared';
import { env } from '../env';
import { rodizioDoMovimento } from '../services/rodizio';
import { prisma } from '../db';
import { erro } from '../lib/erros';
import { dataDB, isoData, num } from '../lib/util';
import { usuarioDe } from '../plugins/auth';
import {
  abrirMovimento,
  doDia,
  desfazerMarcacao,
  estadoAtual,
  fecharMovimento,
  marcarLote,
  marcarNaoAbastecido,
  montarQuadro,
  movimentoAberto,
  reabrirMovimento,
  resumoMovimento,
  ultimasLeituras,
  estaAtrasado,
  movimentosFechados,
  excluirMovimento,
  cancelarMovimento,
} from '../services/movimentos';
import { ordenarNumero } from '../lib/util';

export async function movimentosRotas(app: FastifyInstance) {
  app.get('/api/movimentos/atual', async (req) => estadoAtual(usuarioDe(req).id));

  app.get('/api/movimentos/atual/quadro', async (req) => {
    const e = await estadoAtual(usuarioDe(req).id);
    return e.quadro?.itens ?? [];
  });

  // lista com filtros (admin e conferente): período, status e operador que iniciou ou fechou
  app.get('/api/movimentos', { config: { admin: true, leitura: true } }, async (req) => {
    // data ("2026-12-07") ou data e hora ("2026-12-07T17:00"): com hora, filtra pelo início do movimento
    const dia = z.string().regex(RE_DATA_OU_DATAHORA);
    const q = z
      .object({ de: dia.optional(), ate: dia.optional(), status: z.enum(['ABERTO', 'FECHADO']).optional(), usuario: z.string().uuid().optional() })
      .parse(req.query);
    const lista = await prisma.movimentos.findMany({
      where: {
        ...(temHora(q.de) || temHora(q.ate)
          ? {
              aberto_em: {
                gte: q.de ? limitesFiltro(q.de, q.de, env.TZ).inicio : undefined,
                lte: q.ate ? limitesFiltro(q.ate, q.ate, env.TZ).fim : undefined,
              },
            }
          : { data_referencia: { gte: q.de ? dataDB(q.de) : undefined, lte: q.ate ? dataDB(q.ate) : undefined } }),
        status: q.status,
        ...(q.usuario ? { OR: [{ aberto_por: q.usuario }, { fechado_por: q.usuario }] } : {}),
      },
      orderBy: { data_referencia: 'desc' },
      take: 400,
    });
    const somas = await prisma.abastecimentos.groupBy({
      by: ['movimento_id'],
      where: { movimento_id: { in: lista.map((m) => m.id) } },
      _sum: { diesel_l: true, arla_l: true },
    });
    const soma = new Map(somas.map((s) => [s.movimento_id, s._sum]));
    return Promise.all(
      lista.map(async (m) => {
        const r = (await resumoMovimento(m))!;
        const s = soma.get(m.id);
        return { ...r, atrasado: estaAtrasado(r), diesel_l: num(s?.diesel_l ?? null) ?? 0, arla_l: num(s?.arla_l ?? null) ?? 0 };
      }),
    );
  });

  // aba Movimentos (qualquer perfil): os fechados, com quem pode reabrir
  app.get('/api/movimentos/fechados', async (req) => movimentosFechados(usuarioDe(req)));

  // detalhe (só leitura para o abastecedor; o quadro é o mesmo do admin)
  app.get<{ Params: { id: string } }>('/api/movimentos/:id', async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw erro(404, 'NAO_ENCONTRADO', 'Movimento não encontrado.');
    const r = await resumoMovimento({ id: req.params.id });
    if (!r) throw erro(404, 'NAO_ENCONTRADO', 'Movimento não encontrado.');
    const quadro = await montarQuadro(r.id, usuarioDe(req).id);
    return { movimento: { ...r, atrasado: estaAtrasado(r) }, quadro };
  });

  app.post('/api/movimentos/abrir', async (req, reply) => {
    const m = await abrirMovimento(usuarioDe(req).id);
    return reply.status(201).send(await resumoMovimento(m));
  });

  app.post<{ Params: { id: string } }>('/api/movimentos/:id/fechar', async (req) => {
    const m = await fecharMovimento(req.params.id, usuarioDe(req).id);
    return resumoMovimento(m);
  });

  // cancelar movimento aberto por engano (nenhum veículo preenchido): quem iniciou ou o admin
  app.post<{ Params: { id: string } }>('/api/movimentos/:id/cancelar', async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw erro(404, 'NAO_ENCONTRADO', 'Movimento não encontrado.');
    return cancelarMovimento(req.params.id, usuarioDe(req));
  });

  // admin reabre qualquer movimento; abastecedor só o último, se ele iniciou ou fechou (e a opção estiver ligada)
  app.post<{ Params: { id: string } }>('/api/movimentos/:id/reabrir', async (req) => {
    const { justificativa } = justificativaSchema.parse(req.body);
    const u = usuarioDe(req);
    const m = await reabrirMovimento(req.params.id, u.id, justificativa, u.perfil === 'ADMIN');
    return resumoMovimento(m);
  });

  // admin: exclui o movimento inteiro (lançamentos, marcações e fotos); a justificativa vai para a auditoria
  app.delete<{ Params: { id: string } }>('/api/movimentos/:id', { config: { admin: true } }, async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw erro(404, 'NAO_ENCONTRADO', 'Movimento não encontrado.');
    const { justificativa } = justificativaSchema.parse(req.body);
    return excluirMovimento(req.params.id, usuarioDe(req).id, justificativa);
  });

  app.get<{ Params: { id: string } }>('/api/movimentos/:id/veiculos', { config: { admin: true, leitura: true } }, async (req) => {
    const q = z.object({ situacao: z.enum(SITUACOES).optional() }).parse(req.query);
    const { itens } = await montarQuadro(req.params.id, null);
    return q.situacao ? itens.filter((i) => i.situacao === q.situacao) : itens;
  });

  app.patch<{ Params: { id: string; veiculoId: string } }>('/api/movimentos/:id/veiculos/:veiculoId', async (req) => {
    const u = usuarioDe(req);
    const d = marcacaoSchema.parse(req.body);
    if (d.situacao === 'PENDENTE') return desfazerMarcacao(req.params.id, req.params.veiculoId, u);
    return marcarNaoAbastecido(req.params.id, req.params.veiculoId, u.id, d);
  });

  app.post<{ Params: { id: string } }>('/api/movimentos/:id/nao-abastecidos', async (req) => {
    const u = usuarioDe(req);
    const d = loteSchema.parse(req.body);
    return marcarLote(req.params.id, u.id, d);
  });

  // ---- formulário de lançamento: só PENDENTE (+ NÃO ABASTECIDO que chegou depois); com maquinas=1, só máquinas e fora da lista
  app.get('/api/lancamento/pendentes', async (req) => {
    const q = z.object({ maquinas: z.enum(['0', '1']).optional(), incluir: z.string().uuid().optional() }).parse(req.query);
    const m = await movimentoAberto();
    if (!m) return { movimento_id: null, veiculos: [] };
    const cfg = doDia(await obterConfig(), m);
    const linhas = await prisma.movimento_veiculos.findMany({
      where: { movimento_id: m.id, OR: [{ situacao: 'PENDENTE' }, ...(q.incluir ? [{ veiculo_id: q.incluir, situacao: 'NAO_ABASTECIDO' as const }] : [])] },
      include: { veiculo: true },
    });
    // "Máquina / fora da lista": só o que não está na lista do movimento (os veículos da lista ficam no quadro)
    const veiculos = linhas
      .filter((l) => l.veiculo.ativo && (q.maquinas !== '1' || !l.na_lista || l.veiculo_id === q.incluir))
      .map((l) => ({ v: l.veiculo, mv: l }));
    if (q.maquinas === '1') {
      const jaNoMov = new Set((await prisma.movimento_veiculos.findMany({ where: { movimento_id: m.id }, select: { veiculo_id: true } })).map((x) => x.veiculo_id));
      const fora = await prisma.veiculos.findMany({ where: { ativo: true, controla_pendencia: false } });
      for (const v of fora) if (!jaNoMov.has(v.id)) veiculos.push({ v, mv: null as never });
    }
    const leituras = await ultimasLeituras(m.data_referencia.toISOString().slice(0, 10));
    const ultimos = await prisma.$queryRaw<{ veiculo_id: string; ultimo: Date }[]>`
      SELECT veiculo_id, max(registrado_em) AS ultimo FROM abastecimentos GROUP BY veiculo_id`;
    const ultimoMap = new Map(ultimos.map((u) => [u.veiculo_id, u.ultimo]));
    // rodízio: campos pedidos para cada veículo neste movimento (dia dele ou atrasado)
    const rod = await rodizioDoMovimento(cfg, isoData(m.data_referencia)!);
    return {
      movimento_id: m.id,
      veiculos: ordenarNumero(
        veiculos.map(({ v, mv }) => ({
          veiculo_id: v.id,
          numero_ordem: v.numero_ordem,
          tipo: v.tipo,
          modelo: v.modelo,
          placa: v.placa,
          tanque_diesel_l: num(v.tanque_diesel_l),
          tanque_arla_l: num(v.tanque_arla_l),
          usa_roleta: pedeCampo(cfg, 'roleta', v),
          usa_arla: pedeCampo(cfg, 'arla', v),
          diario_obrigatorio: v.abastecimento_diario_obrigatorio,
          na_lista: mv ? mv.na_lista : false,
          situacao: mv?.situacao ?? 'PENDENTE',
          roleta_movimento: mv ? num(mv.roleta) : null,
          roleta_nao_lida_motivo: mv?.roleta_nao_lida_motivo ?? null,
          ultima_roleta: leituras.get(v.id)?.roleta ?? null,
          ultima_roleta_data: leituras.get(v.id)?.data ?? null,
          ultimo_abastecimento: ultimoMap.get(v.id) ?? null,
          rodizio: rod.get(v.id) ?? null,
        })),
      ),
    };
  });
}
