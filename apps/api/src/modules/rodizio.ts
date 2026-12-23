import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { nomeSlot, slotDoDia } from '@cbh/shared';
import { prisma } from '../db';
import { auditar } from '../lib/auditoria';
import { obterConfig } from '../lib/config';
import { erro } from '../lib/erros';
import { dataDB, isoData, ordenarNumero } from '../lib/util';
import { usuarioDe } from '../plugins/auth';
import { doDia, hojeLocal, movimentoAberto } from '../services/movimentos';
import { camposEmRodizio, garantirRodizio, rodizioDoMovimento } from '../services/rodizio';

/** Admin: a divisão da frota de um campo em rodízio (dia de cada veículo), com a situação de hoje. */
export async function rodizioRotas(app: FastifyInstance) {
  const admin = { config: { admin: true } };

  const campoDe = async (id: string) => {
    const cfg = await obterConfig();
    const c = camposEmRodizio(cfg).find((x) => x.id === id);
    if (!c) throw erro(404, 'NAO_ENCONTRADO', 'Campo não está em rodízio (ou está desligado).');
    return { cfg, c };
  };

  app.get<{ Params: { campo: string } }>('/api/rodizio/:campo', { config: { admin: true, leitura: true } }, async (req) => {
    const { cfg, c } = await campoDe(req.params.campo);
    const ciclo = c.rodizio_ciclo ?? 7;
    await garantirRodizio(cfg);
    // vale o movimento aberto; sem movimento, o dia de hoje
    const m = await movimentoAberto();
    const data = m ? isoData(m.data_referencia)! : hojeLocal();
    const cfgDia = m ? doDia(cfg, m) : cfg;
    const [linhas, rod] = await Promise.all([
      prisma.rodizio_veiculos.findMany({ where: { campo_id: c.id }, include: { veiculo: { select: { numero_ordem: true, tipo: true } } } }),
      rodizioDoMovimento(cfgDia, data),
    ]);
    // última conferência até hoje (inclusive o movimento atual)
    const ultimas = await prisma.$queryRaw<{ veiculo_id: string; ultima: Date }[]>`
      SELECT a.veiculo_id, max(m.data_referencia) AS ultima
      FROM abastecimentos a JOIN movimentos m ON m.id = a.movimento_id
      WHERE jsonb_exists(a.extras, ${c.id}) OR jsonb_exists(a.fotos_extras, ${c.id})
      GROUP BY a.veiculo_id`;
    const ult = new Map(ultimas.map((u) => [u.veiculo_id, isoData(u.ultima)]));
    const veiculos = ordenarNumero(
      linhas.map((l) => {
        const devido = rod.get(l.veiculo_id)?.devidos[c.id] ?? null;
        const u = ult.get(l.veiculo_id) ?? null;
        return {
          veiculo_id: l.veiculo_id,
          numero_ordem: l.veiculo.numero_ordem,
          tipo: l.veiculo.tipo,
          slot: l.slot,
          ultima: u,
          // feito hoje / pedido hoje (dia dele) / atrasado / em dia
          situacao: u === data ? 'feito' : devido === 'atrasado' ? 'atrasado' : devido === 'dia' ? 'hoje' : 'em_dia',
        };
      }),
    );
    return {
      campo: { id: c.id, rotulo: c.rotulo, ciclo, repescagem: c.rodizio_repescagem !== false, inicio: c.rodizio_inicio },
      data,
      slot_hoje: slotDoDia(data, ciclo),
      dias: Array.from({ length: ciclo }, (_, s) => ({ slot: s, nome: nomeSlot(s, ciclo), total: veiculos.filter((v) => v.slot === s).length })),
      veiculos,
    };
  });

  app.patch<{ Params: { campo: string; veiculo: string } }>('/api/rodizio/:campo/veiculos/:veiculo', admin, async (req) => {
    const { c } = await campoDe(req.params.campo);
    const { slot } = z.object({ slot: z.number().int().min(0).max((c.rodizio_ciclo ?? 7) - 1) }).parse(req.body);
    const atual = await prisma.rodizio_veiculos.findUnique({ where: { campo_id_veiculo_id: { campo_id: c.id, veiculo_id: req.params.veiculo } } });
    if (!atual) throw erro(404, 'NAO_ENCONTRADO', 'Veículo fora do rodízio deste campo.');
    await prisma.rodizio_veiculos.update({ where: { campo_id_veiculo_id: { campo_id: c.id, veiculo_id: req.params.veiculo } }, data: { slot, atribuido_em: dataDB(hojeLocal()) } }); // conta a partir de hoje: a troca não deixa ninguém atrasado
    await auditar(prisma, { entidade: 'rodizio', entidade_id: req.params.veiculo, acao: 'MUDAR_DIA', antes: { campo: c.id, slot: atual.slot }, depois: { campo: c.id, slot }, usuario_id: usuarioDe(req).id });
    return { ok: true };
  });

  /** Divide a frota de novo, por igual (a partir de hoje: ninguém fica atrasado pela troca). */
  app.post<{ Params: { campo: string } }>('/api/rodizio/:campo/redistribuir', admin, async (req) => {
    const { cfg, c } = await campoDe(req.params.campo);
    await prisma.rodizio_veiculos.deleteMany({ where: { campo_id: c.id } });
    await garantirRodizio(cfg);
    await auditar(prisma, { entidade: 'rodizio', acao: 'REDISTRIBUIR', depois: { campo: c.id }, usuario_id: usuarioDe(req).id });
    return { ok: true };
  });
}
