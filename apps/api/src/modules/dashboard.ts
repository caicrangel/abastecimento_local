import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  dataLocalISO,
  diasSemAbastecer,
  formatDataBR,
  minutosDoDia,
  movimentosSeguidosSemAbastecer,
  partesLocais,
  situacaoAT,
} from '@cbh/shared';
import { prisma } from '../db';
import { env } from '../env';
import { obterConfig } from '../lib/config';
import { erro } from '../lib/erros';
import { dataDB, isoData, num, ordenarNumero } from '../lib/util';
import { usuarioDe } from '../plugins/auth';
import { dataRefAgora, montarQuadro, movimentoAberto, resumoMovimento, ultimosAbastecimentos } from '../services/movimentos';

interface Alerta {
  nivel: 'critico' | 'atencao';
  tipo: string;
  titulo: string;
  detalhe?: string;
  veiculos?: string[];
}

async function totaisPorMovimento(ids: string[]) {
  if (!ids.length) return new Map<string, { diesel: number; arla: number; abastecidos: number; passageiros: number; com_passageiros: number }>();
  const ab = await prisma.abastecimentos.groupBy({ by: ['movimento_id'], where: { movimento_id: { in: ids } }, _sum: { diesel_l: true, arla_l: true }, _count: { _all: true } });
  const ps = await prisma.movimento_veiculos.groupBy({ by: ['movimento_id'], where: { movimento_id: { in: ids }, passageiros: { not: null } }, _sum: { passageiros: true }, _count: { _all: true } });
  const m = new Map<string, { diesel: number; arla: number; abastecidos: number; passageiros: number; com_passageiros: number }>();
  for (const id of ids) m.set(id, { diesel: 0, arla: 0, abastecidos: 0, passageiros: 0, com_passageiros: 0 });
  for (const a of ab) Object.assign(m.get(a.movimento_id)!, { diesel: num(a._sum.diesel_l) ?? 0, arla: num(a._sum.arla_l) ?? 0, abastecidos: a._count._all });
  for (const p of ps) Object.assign(m.get(p.movimento_id)!, { passageiros: p._sum.passageiros ?? 0, com_passageiros: p._count._all });
  return m;
}

function indicadores(t: { diesel: number; arla: number; abastecidos: number; passageiros: number; com_passageiros: number }) {
  return {
    diesel_l: Math.round(t.diesel * 10) / 10,
    arla_l: Math.round(t.arla * 10) / 10,
    arla_pct: t.diesel ? (t.arla / t.diesel) * 100 : null,
    passageiros: t.passageiros,
    diesel_medio: t.abastecidos ? t.diesel / t.abastecidos : null,
    passageiros_por_veiculo: t.com_passageiros ? t.passageiros / t.com_passageiros : null,
  };
}

export async function dashboardRotas(app: FastifyInstance) {
  app.get('/api/dashboard', { config: { admin: true } }, async (req) => {
    const q = z.object({ movimento: z.string().uuid().optional() }).parse(req.query);
    const cfg = await obterConfig();
    const aberto = await movimentoAberto();
    const mov = q.movimento
      ? await prisma.movimentos.findUnique({ where: { id: q.movimento } })
      : aberto ?? (await prisma.movimentos.findFirst({ orderBy: { data_referencia: 'desc' } }));
    const dataRefHoje = await dataRefAgora();
    const alertas: Alerta[] = [];

    // ---- alertas gerais (não dependem do movimento)
    if (aberto && isoData(aberto.data_referencia)! < dataRefHoje) {
      const faltam = await prisma.movimento_veiculos.count({ where: { movimento_id: aberto.id, na_lista: true, situacao: 'PENDENTE' } });
      alertas.push({
        nivel: 'critico',
        tipo: 'ANTERIOR_ABERTO',
        titulo: `Movimento de ${formatDataBR(isoData(aberto.data_referencia))} não foi fechado`,
        detalhe: faltam ? `Faltam ${faltam} veículo(s) sem conferência. O próximo movimento não abre até resolver.` : 'Todos conferidos: falta só fechar.',
      });
    }
    const [veiculosAtivos, ultimos] = await Promise.all([prisma.veiculos.findMany({ where: { ativo: true } }), ultimosAbastecimentos()]);
    const hoje = dataLocalISO(new Date(), env.TZ);
    const at = { critico: [] as string[], atencao: [] as string[] };
    for (const v of veiculosAtivos) {
      const u = ultimos.get(v.id);
      const dias = diasSemAbastecer(u ? dataLocalISO(u, env.TZ) : dataLocalISO(v.criado_em, env.TZ), hoje);
      const s = situacaoAT(dias, cfg.at_dias_atencao, cfg.at_dias_critico);
      if (s === 'critico') at.critico.push(`${v.numero_ordem} (${dias} d)`);
      else if (s === 'atencao') at.atencao.push(`${v.numero_ordem} (${dias} d)`);
    }
    if (at.critico.length) alertas.push({ nivel: 'critico', tipo: 'AT', titulo: `${at.critico.length} veículo(s) com ${cfg.at_dias_critico}+ dias sem abastecer (risco de perder a AT)`, veiculos: at.critico });
    if (at.atencao.length) alertas.push({ nivel: 'atencao', tipo: 'AT', titulo: `${at.atencao.length} veículo(s) com ${cfg.at_dias_atencao}+ dias sem abastecer`, veiculos: at.atencao });

    if (!mov) {
      return { movimento: null, alertas, progresso: null, indicadores: null, comparacao: null, por_hora: [], por_abastecedor: [], ultimos: [], quadro: null };
    }
    const dataRef = isoData(mov.data_referencia)!;
    const resumo = await resumoMovimento(mov);
    const quadro = await montarQuadro(mov.id, null);
    const itensLista = quadro.itens.filter((i) => i.na_lista);

    // ---- diário obrigatório (600 L)
    const diarioNao = itensLista.filter((i) => i.diario_obrigatorio && i.situacao === 'NAO_ABASTECIDO').map((i) => `${i.numero_ordem} — ${i.motivo ?? ''}`);
    if (diarioNao.length) alertas.push({ nivel: 'critico', tipo: 'DIARIO_NAO_ABASTECIDO', titulo: `${diarioNao.length} veículo(s) de abastecimento diário obrigatório NÃO ABASTECIDO(S)`, veiculos: diarioNao });
    const diarioPend = itensLista.filter((i) => i.diario_obrigatorio && i.situacao === 'PENDENTE').map((i) => i.numero_ordem);
    if (diarioPend.length && mov.status === 'ABERTO') alertas.push({ nivel: 'atencao', tipo: 'DIARIO_PENDENTE', titulo: `${diarioPend.length} veículo(s) de 600 L ainda pendente(s)`, veiculos: diarioPend });

    // ---- movimentos seguidos sem abastecer (tanque menor)
    const ultimosMovs = await prisma.movimentos.findMany({ where: { data_referencia: { lte: dataDB(dataRef) } }, orderBy: { data_referencia: 'desc' }, take: 15, select: { id: true } });
    const hist = await prisma.movimento_veiculos.findMany({ where: { movimento_id: { in: ultimosMovs.map((m) => m.id) } }, select: { movimento_id: true, veiculo_id: true, situacao: true } });
    const porVeic = new Map<string, Map<string, string>>();
    for (const h of hist) {
      if (!porVeic.has(h.veiculo_id)) porVeic.set(h.veiculo_id, new Map());
      porVeic.get(h.veiculo_id)!.set(h.movimento_id, h.situacao);
    }
    const seguidos: string[] = [];
    for (const i of itensLista) {
      if (i.diario_obrigatorio) continue;
      const mapa = porVeic.get(i.veiculo_id);
      if (!mapa) continue;
      const n = movimentosSeguidosSemAbastecer(ultimosMovs.map((m) => mapa.get(m.id) ?? null));
      if (n >= cfg.movimentos_sem_abastecer_alerta) seguidos.push(`${i.numero_ordem} (${n} mov.)`);
    }
    if (seguidos.length) alertas.push({ nivel: 'atencao', tipo: 'SEGUIDOS', titulo: `${seguidos.length} veículo(s) com ${cfg.movimentos_sem_abastecer_alerta}+ movimentos seguidos sem abastecer`, veiculos: seguidos });

    // ---- inconsistências do movimento
    const inc: Record<string, string[]> = {};
    for (const i of quadro.itens) for (const f of i.flags) (inc[f] ??= []).push(i.numero_ordem);
    const nomesFlag: Record<string, string> = {
      ROLETA_NAO_LIDA: 'roleta não lida',
      ROLETA_MENOR: 'roleta menor que a anterior',
      SALTO_ROLETA: 'salto grande na roleta',
      DIESEL_ALTO: 'diesel alto',
      EDITADO: 'lançamento(s) corrigido(s)',
    };
    for (const [f, vs] of Object.entries(inc)) {
      alertas.push({ nivel: 'atencao', tipo: f, titulo: `${vs.length} com ${nomesFlag[f] ?? f}`, veiculos: vs });
    }
    alertas.sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === 'critico' ? -1 : 1));

    // ---- progresso, ritmo e previsão
    const abast = await prisma.abastecimentos.findMany({ where: { movimento_id: mov.id }, include: { usuario: { select: { nome: true } }, veiculo: { select: { numero_ordem: true } } }, orderBy: { registrado_em: 'desc' } });
    const umaHora = Date.now() - 3600_000;
    const ritmo = abast.filter((a) => a.registrado_em.getTime() >= umaHora).length;
    const pendentes = resumo!.pendentes;
    const previsao = mov.status === 'ABERTO' && ritmo > 0 && pendentes > 0 ? new Date(Date.now() + (pendentes / ritmo) * 3600_000) : null;

    // ---- indicadores e comparação com a média dos últimos 7 fechados
    const anteriores = await prisma.movimentos.findMany({ where: { status: 'FECHADO', data_referencia: { lt: dataDB(dataRef) } }, orderBy: { data_referencia: 'desc' }, take: 7, select: { id: true } });
    const totais = await totaisPorMovimento([mov.id, ...anteriores.map((a) => a.id)]);
    const atual = indicadores(totais.get(mov.id)!);
    let comparacao = null;
    if (anteriores.length) {
      const soma = { diesel: 0, arla: 0, abastecidos: 0, passageiros: 0, com_passageiros: 0 };
      for (const a of anteriores) {
        const t = totais.get(a.id)!;
        for (const k of Object.keys(soma) as (keyof typeof soma)[]) soma[k] += t[k];
      }
      const n = anteriores.length;
      const media = indicadores({ diesel: soma.diesel / n, arla: soma.arla / n, abastecidos: soma.abastecidos / n, passageiros: soma.passageiros / n, com_passageiros: soma.com_passageiros / n });
      comparacao = { movimentos: n, ...media };
    }

    // ---- lançamentos por hora (18h → 05h)
    const ini = Math.floor(minutosDoDia(cfg.movimento_hora_inicio) / 60);
    const fim = Math.floor(minutosDoDia(cfg.movimento_hora_fim) / 60);
    const horas: number[] = [];
    for (let h = ini; h !== fim; h = (h + 1) % 24) horas.push(h);
    const contHora = new Map<number, number>();
    for (const a of abast) {
      const h = partesLocais(a.registrado_em, env.TZ).hora;
      contHora.set(h, (contHora.get(h) ?? 0) + 1);
    }
    const foraDoTurno = [...contHora.keys()].filter((h) => !horas.includes(h)).sort((a, b) => a - b);
    const por_hora = [...horas, ...foraDoTurno].map((h) => ({ hora: h, rotulo: `${String(h).padStart(2, '0')}h`, quantidade: contHora.get(h) ?? 0 }));

    // ---- por abastecedor
    const porAb = new Map<string, { nome: string; lancamentos: number; diesel_l: number; arla_l: number }>();
    for (const a of abast) {
      const x = porAb.get(a.usuario_id) ?? { nome: a.usuario.nome, lancamentos: 0, diesel_l: 0, arla_l: 0 };
      x.lancamentos++;
      x.diesel_l += Number(a.diesel_l);
      x.arla_l += num(a.arla_l) ?? 0;
      porAb.set(a.usuario_id, x);
    }

    return {
      movimento: { ...resumo!, atrasado: mov.status === 'ABERTO' && dataRef < dataRefHoje },
      progresso: {
        total: resumo!.total,
        abastecidos: resumo!.abastecidos,
        nao_abastecidos: resumo!.nao_abastecidos,
        pendentes,
        pct: resumo!.total ? (resumo!.abastecidos / resumo!.total) * 100 : 0,
        ritmo_hora: ritmo,
        previsao_termino: previsao,
        fora_da_lista: quadro.resumo.fora_da_lista,
      },
      indicadores: atual,
      comparacao,
      alertas,
      por_hora,
      por_abastecedor: [...porAb.values()].sort((a, b) => b.lancamentos - a.lancamentos),
      ultimos: abast.slice(0, 12).map((a) => ({
        id: a.id,
        numero_ordem: a.veiculo.numero_ordem,
        abastecedor: a.usuario.nome,
        registrado_em: a.registrado_em,
        diesel_l: num(a.diesel_l),
        arla_l: num(a.arla_l),
        tem_foto: a.foto_path !== 'REMOVIDA',
        flags: a.flags,
      })),
      quadro,
    };
  });

  /**
   * Dashboard operacional (aba "Resumo" do abastecedor): só informativo.
   * Movimento atual (ou o mais recente), meus números, equipe, ritmo, prioridades da noite e últimas noites.
   */
  app.get('/api/dashboard/operacional', async (req) => {
    const eu = usuarioDe(req);
    const cfg = await obterConfig();
    const aberto = await movimentoAberto();
    const mov = aberto ?? (await prisma.movimentos.findFirst({ orderBy: { data_referencia: 'desc' } }));
    const resumo = await resumoMovimento(mov);

    // ---- últimas noites (fechadas): progresso da equipe e a minha parte
    const noitesMov = await prisma.movimentos.findMany({ where: { status: 'FECHADO', ...(mov ? { id: { not: mov.id } } : {}) }, orderBy: { data_referencia: 'desc' }, take: 7, select: { id: true, data_referencia: true } });
    const ids = noitesMov.map((m) => m.id);
    const [sit, meusNoites] = await Promise.all([
      ids.length ? prisma.movimento_veiculos.groupBy({ by: ['movimento_id', 'situacao'], where: { movimento_id: { in: ids }, na_lista: true }, _count: { _all: true } }) : Promise.resolve([]),
      ids.length ? prisma.abastecimentos.groupBy({ by: ['movimento_id'], where: { movimento_id: { in: ids }, usuario_id: eu.id }, _count: { _all: true }, _sum: { diesel_l: true } }) : Promise.resolve([]),
    ]);
    const noites = noitesMov.map((m) => {
      const c = (s: string) => sit.find((x) => x.movimento_id === m.id && x.situacao === s)?._count._all ?? 0;
      const meu = meusNoites.find((x) => x.movimento_id === m.id);
      return {
        data_referencia: isoData(m.data_referencia),
        total: c('ABASTECIDO') + c('NAO_ABASTECIDO') + c('PENDENTE'),
        abastecidos: c('ABASTECIDO'),
        nao_abastecidos: c('NAO_ABASTECIDO'),
        meus: meu?._count._all ?? 0,
        meu_diesel_l: num(meu?._sum.diesel_l) ?? 0,
      };
    });

    if (!mov || !resumo) return { movimento: null, progresso: null, eu: null, equipe: [], por_hora: [], prioridades: null, noites };

    const abast = await prisma.abastecimentos.findMany({ where: { movimento_id: mov.id }, include: { usuario: { select: { nome: true } } }, orderBy: { registrado_em: 'asc' } });
    const meus = abast.filter((a) => a.usuario_id === eu.id);
    const marcados = await prisma.movimento_veiculos.count({ where: { movimento_id: mov.id, situacao: 'NAO_ABASTECIDO', ciencia_por: eu.id } });
    const umaHora = Date.now() - 3600_000;
    const ritmo = abast.filter((a) => a.registrado_em.getTime() >= umaHora).length;
    const meuRitmo = meus.filter((a) => a.registrado_em.getTime() >= umaHora).length;
    const previsao = mov.status === 'ABERTO' && ritmo > 0 && resumo.pendentes > 0 ? new Date(Date.now() + (resumo.pendentes / ritmo) * 3600_000) : null;

    // ---- por hora: equipe x eu
    const ini = Math.floor(minutosDoDia(cfg.movimento_hora_inicio) / 60);
    const fim = Math.floor(minutosDoDia(cfg.movimento_hora_fim) / 60);
    const horas: number[] = [];
    for (let h = ini; h !== fim; h = (h + 1) % 24) horas.push(h);
    const tot = new Map<number, number>();
    const mm = new Map<number, number>();
    for (const a of abast) {
      const h = partesLocais(a.registrado_em, env.TZ).hora;
      tot.set(h, (tot.get(h) ?? 0) + 1);
      if (a.usuario_id === eu.id) mm.set(h, (mm.get(h) ?? 0) + 1);
    }
    for (const h of tot.keys()) if (!horas.includes(h)) horas.push(h);
    const por_hora = horas.map((h) => ({ rotulo: String(h).padStart(2, '0'), total: tot.get(h) ?? 0, meus: mm.get(h) ?? 0 }));

    // ---- equipe
    const porAb = new Map<string, { nome: string; lancamentos: number; eu: boolean }>();
    for (const a of abast) {
      const x = porAb.get(a.usuario_id) ?? { nome: a.usuario.nome, lancamentos: 0, eu: a.usuario_id === eu.id };
      x.lancamentos++;
      porAb.set(a.usuario_id, x);
    }

    // ---- prioridades entre os pendentes: diário obrigatório, vários movimentos sem abastecer, AT
    const pend = await prisma.movimento_veiculos.findMany({ where: { movimento_id: mov.id, na_lista: true, situacao: 'PENDENTE' }, include: { veiculo: true } });
    const diarios = ordenarNumero(pend.filter((p) => p.veiculo.abastecimento_diario_obrigatorio).map((p) => ({ numero_ordem: p.veiculo.numero_ordem }))).map((v) => v.numero_ordem);
    const ultimosMovs = await prisma.movimentos.findMany({ where: { data_referencia: { lt: mov.data_referencia } }, orderBy: { data_referencia: 'desc' }, take: 15, select: { id: true } });
    const hist = pend.length
      ? await prisma.movimento_veiculos.findMany({ where: { movimento_id: { in: ultimosMovs.map((m) => m.id) }, veiculo_id: { in: pend.map((p) => p.veiculo_id) } }, select: { movimento_id: true, veiculo_id: true, situacao: true } })
      : [];
    const ultimosAb = await ultimosAbastecimentos();
    const hoje = dataLocalISO(new Date(), env.TZ);
    const seguidos: { numero_ordem: string; movimentos: number }[] = [];
    const at: { numero_ordem: string; dias: number | null }[] = [];
    for (const p of pend) {
      const mapa = new Map(hist.filter((h) => h.veiculo_id === p.veiculo_id).map((h) => [h.movimento_id, h.situacao]));
      const n = movimentosSeguidosSemAbastecer(ultimosMovs.map((m) => mapa.get(m.id) ?? null));
      if (!p.veiculo.abastecimento_diario_obrigatorio && n >= cfg.movimentos_sem_abastecer_alerta) seguidos.push({ numero_ordem: p.veiculo.numero_ordem, movimentos: n });
      const u = ultimosAb.get(p.veiculo_id);
      const dias = diasSemAbastecer(u ? dataLocalISO(u, env.TZ) : dataLocalISO(p.veiculo.criado_em, env.TZ), hoje);
      if (situacaoAT(dias, cfg.at_dias_atencao, cfg.at_dias_critico) !== 'ok') at.push({ numero_ordem: p.veiculo.numero_ordem, dias });
    }
    seguidos.sort((a, b) => b.movimentos - a.movimentos);
    at.sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0));

    return {
      movimento: { ...resumo, atrasado: mov.status === 'ABERTO' && isoData(mov.data_referencia)! < (await dataRefAgora()) },
      progresso: {
        total: resumo.total,
        abastecidos: resumo.abastecidos,
        nao_abastecidos: resumo.nao_abastecidos,
        pendentes: resumo.pendentes,
        pct: resumo.total ? ((resumo.abastecidos + resumo.nao_abastecidos) / resumo.total) * 100 : 0,
        ritmo_hora: ritmo,
        previsao_termino: previsao,
      },
      eu: {
        lancamentos: meus.length,
        diesel_l: Math.round(meus.reduce((s, a) => s + Number(a.diesel_l), 0) * 10) / 10,
        arla_l: Math.round(meus.reduce((s, a) => s + (num(a.arla_l) ?? 0), 0) * 10) / 10,
        nao_abastecidos_marcados: marcados,
        ritmo_hora: meuRitmo,
        primeiro_em: meus[0]?.registrado_em ?? null,
        ultimo_em: meus.at(-1)?.registrado_em ?? null,
        parte_pct: abast.length ? (meus.length / abast.length) * 100 : 0,
      },
      equipe: [...porAb.values()].sort((a, b) => b.lancamentos - a.lancamentos),
      por_hora,
      prioridades: { diarios_pendentes: diarios, seguidos_sem_abastecer: seguidos.slice(0, 30), at: at.slice(0, 30) },
      noites,
    };
  });

  app.get('/api/dashboard/movimentos', { config: { admin: true } }, async () => {
    const lista = await prisma.movimentos.findMany({ orderBy: { data_referencia: 'desc' }, take: 60, select: { id: true, data_referencia: true, status: true } });
    if (!lista) throw erro(404, 'NAO_ENCONTRADO', '—');
    return lista.map((m) => ({ id: m.id, data_referencia: isoData(m.data_referencia), status: m.status }));
  });
}
