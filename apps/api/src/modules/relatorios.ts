import type { FastifyInstance, FastifyRequest } from 'fastify';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import {
  pedeFotoExtra,
  CAMPOS_SISTEMA,
  chaveFotoSistema,
  ROTULO_PERFIL,
  RE_DATA_OU_DATAHORA,
  formatFiltroBR,
  limitesFiltro,
  soData,
  temHora,
  formatarExtra,
  type ValorExtra,
  type Config,
  dataLocalISO,
  diasSemAbastecer,
  FLAG_LABEL,
  movimentosSeguidosSemAbastecer,
  partesLocais,
  situacaoAT,
  somarDias,
  TIPO_LABEL,
  COLUNAS_R2,
  type Flag,
  type TipoVeiculo,
} from '@cbh/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { env } from '../env';
import { obterConfig } from '../lib/config';
import { erro } from '../lib/erros';
import { lerFotosExtras } from '../lib/fotos';
import { dataDB, isoData, num, ordenarNumero } from '../lib/util';
import { hojeLocal, ultimosAbastecimentos } from '../services/movimentos';

type TipoCol = 'texto' | 'inteiro' | 'decimal' | 'pct' | 'data' | 'datahora' | 'hora' | 'link';
interface Coluna {
  campo: string;
  titulo: string;
  tipo: TipoCol;
}
interface Relatorio {
  codigo: string;
  titulo: string;
  colunas: Coluna[];
  linhas: Record<string, unknown>[];
  totais?: Record<string, unknown>;
}

const filtrosSchema = z.object({
  // data ("2026-12-07") ou data e hora local ("2026-12-07T17:00")
  de: z.string().regex(RE_DATA_OU_DATAHORA).optional(),
  ate: z.string().regex(RE_DATA_OU_DATAHORA).optional(),
  veiculo: z.string().optional(),
  tipo: z.enum(['ONIBUS', 'APOIO', 'MAQUINA']).optional(),
  usuario: z.string().uuid().optional(),
  // R2, R7 e R8: tipo da ocorrência (alerta); COM/SEM = com ou sem qualquer alerta (R2 e R8)
  ocorrencia: z.enum(['ROLETA_MENOR', 'SALTO_ROLETA', 'ROLETA_NAO_LIDA', 'DIESEL_ALTO', 'EDITADO', 'COM', 'SEM']).optional(),
  // R3: motivo do não abastecimento
  motivo: z.string().uuid().optional(),
  // R6: situação da AT
  situacao: z.enum(['critico', 'atencao', 'ok']).optional(),
  layout: z.enum(['padrao', 'planilha']).optional(),
  formato: z.enum(['json', 'csv', 'xlsx']).default('json'),
});
type Filtros = z.infer<typeof filtrosSchema>;

export const RELATORIOS: Record<string, string> = {
  R1: 'Resumo por movimento',
  R2: 'Lançamentos detalhados',
  R3: 'Não abastecidos',
  R4: 'Por veículo',
  R5: 'Por abastecedor',
  R6: 'Dias sem abastecer (AT)',
  R7: 'Inconsistências',
  R8: 'Roleta / SBE',
};

/** Colunas do R2 que vêm da configuração: fotos de contraprova dos campos do sistema e campos criados (valor e foto). */
export function colunasDinamicasR2(cfg: Config): { campo: string; titulo: string; tipo: TipoCol }[] {
  return [
    ...CAMPOS_SISTEMA.filter((id) => id !== 'foto' && cfg.campos_sistema[id].exigir_foto).map((id) => ({
      campo: `foto_${chaveFotoSistema(id)}`,
      titulo: `${cfg.campos_sistema[id].rotulo} (foto)`,
      tipo: 'link' as TipoCol,
    })),
    ...cfg.campos_extras.flatMap((c) => [
      ...(c.tipo !== 'foto' ? [{ campo: `extra_${c.id}`, titulo: c.unidade ? `${c.rotulo} (${c.unidade})` : c.rotulo, tipo: 'texto' as TipoCol }] : []),
      ...(pedeFotoExtra(c) ? [{ campo: `extra_foto_${c.id}`, titulo: c.tipo === 'foto' ? c.rotulo : `${c.rotulo} (foto)`, tipo: 'link' as TipoCol }] : []),
    ]),
  ];
}

/** A linha passa no filtro de ocorrência? (sem filtro, passa) */
function passaOcorrencia(f: Filtros, flags: string[]) {
  if (!f.ocorrencia) return true;
  if (f.ocorrencia === 'COM') return flags.length > 0;
  if (f.ocorrencia === 'SEM') return flags.length === 0;
  return flags.includes(f.ocorrencia);
}

const flagTxt = (fs: string[]) => fs.map((f) => FLAG_LABEL[f as Flag] ?? f).join(', ');

/**
 * Período dos relatórios. Só datas: pelo dia do movimento (data de referência).
 * Com hora: os movimentos INICIADOS dentro da janela (ex.: 07/12 17:00 a 08/12 05:00 → o movimento de 07/12).
 * `de`/`ate` voltam só com a data (usados em cálculos por dia); `texto` é o que vai no título.
 */
async function periodo(f: Filtros) {
  const ateBruto = f.ate ?? hojeLocal();
  const deBruto = f.de ?? somarDias(soData(ateBruto), -6);
  const de = soData(deBruto);
  const ate = soData(ateBruto);
  const comHora = temHora(deBruto) || temHora(ateBruto);
  const texto = `${formatFiltroBR(deBruto)} a ${formatFiltroBR(ateBruto)}`;
  if (comHora) {
    const { inicio, fim } = limitesFiltro(deBruto, ateBruto, env.TZ);
    return { de, ate, texto, where: { aberto_em: { gte: inicio, lte: fim } } satisfies Prisma.movimentosWhereInput };
  }
  return { de, ate, texto, where: { data_referencia: { gte: dataDB(de), lte: dataDB(ate) } } satisfies Prisma.movimentosWhereInput };
}

function filtroVeiculo(f: Filtros): Prisma.veiculosWhereInput {
  const w: Prisma.veiculosWhereInput = {};
  if (f.tipo) w.tipo = f.tipo;
  if (f.veiculo) w.numero_ordem = f.veiculo;
  return w;
}

async function r1(f: Filtros): Promise<Relatorio> {
  const p = await periodo(f);
  const movs = await prisma.movimentos.findMany({ where: p.where, orderBy: { data_referencia: 'asc' } });
  const ids = movs.map((m) => m.id);
  const sit = await prisma.movimento_veiculos.groupBy({ by: ['movimento_id', 'situacao'], where: { movimento_id: { in: ids }, na_lista: true, veiculo: filtroVeiculo(f) }, _count: { _all: true } });
  const ab = await prisma.abastecimentos.groupBy({ by: ['movimento_id'], where: { movimento_id: { in: ids }, veiculo: filtroVeiculo(f) }, _sum: { diesel_l: true, arla_l: true } });
  const pas = await prisma.movimento_veiculos.groupBy({ by: ['movimento_id'], where: { movimento_id: { in: ids }, veiculo: filtroVeiculo(f) }, _sum: { passageiros: true } });
  const linhas = movs.map((m) => {
    const c = (s: string) => sit.find((x) => x.movimento_id === m.id && x.situacao === s)?._count._all ?? 0;
    const a = ab.find((x) => x.movimento_id === m.id);
    const diesel = num(a?._sum.diesel_l) ?? 0;
    const arla = num(a?._sum.arla_l) ?? 0;
    return {
      data: isoData(m.data_referencia),
      status: m.status === 'ABERTO' ? 'Aberto' : 'Fechado',
      abastecidos: c('ABASTECIDO'),
      nao_abastecidos: c('NAO_ABASTECIDO'),
      pendentes: c('PENDENTE'),
      diesel_l: diesel,
      arla_l: arla,
      arla_pct: diesel ? arla / diesel : null,
      passageiros: pas.find((x) => x.movimento_id === m.id)?._sum.passageiros ?? 0,
    };
  });
  const soma = (k: string) => linhas.reduce((s, l) => s + (Number((l as Record<string, unknown>)[k]) || 0), 0);
  return {
    codigo: 'R1',
    titulo: `${RELATORIOS.R1} — ${p.texto}`,
    colunas: [
      { campo: 'data', titulo: 'Data', tipo: 'data' },
      { campo: 'status', titulo: 'Status', tipo: 'texto' },
      { campo: 'abastecidos', titulo: 'Abastecidos', tipo: 'inteiro' },
      { campo: 'nao_abastecidos', titulo: 'Não abastecidos', tipo: 'inteiro' },
      { campo: 'pendentes', titulo: 'Pendentes', tipo: 'inteiro' },
      { campo: 'diesel_l', titulo: 'Diesel (L)', tipo: 'decimal' },
      { campo: 'arla_l', titulo: 'ARLA (L)', tipo: 'decimal' },
      { campo: 'arla_pct', titulo: 'ARLA %', tipo: 'pct' },
      { campo: 'passageiros', titulo: 'Passageiros', tipo: 'inteiro' },
    ],
    linhas,
    totais: {
      data: 'Total',
      abastecidos: soma('abastecidos'),
      nao_abastecidos: soma('nao_abastecidos'),
      pendentes: soma('pendentes'),
      diesel_l: soma('diesel_l'),
      arla_l: soma('arla_l'),
      arla_pct: soma('diesel_l') ? soma('arla_l') / soma('diesel_l') : null,
      passageiros: soma('passageiros'),
    },
  };
}

async function r2(f: Filtros, base: string): Promise<Relatorio> {
  const p = await periodo(f);
  const cfg = await obterConfig();
  const lista = await prisma.abastecimentos.findMany({
    where: { movimento: p.where, veiculo: filtroVeiculo(f), ...(f.usuario ? { usuario_id: f.usuario } : {}) },
    include: { veiculo: true, usuario: { select: { nome: true } }, movimento: { select: { data_referencia: true } } },
    orderBy: [{ movimento: { data_referencia: 'asc' } }, { registrado_em: 'asc' }],
  });
  const mvs = await prisma.movimento_veiculos.findMany({
    where: { OR: lista.map((a) => ({ movimento_id: a.movimento_id, veiculo_id: a.veiculo_id })) },
  });
  const mvMap = new Map(mvs.map((m) => [`${m.movimento_id}|${m.veiculo_id}`, m]));
  const sisComFoto = CAMPOS_SISTEMA.filter((id) => id !== 'foto' && cfg.campos_sistema[id].exigir_foto);
  const filtrados = lista.filter((a) => passaOcorrencia(f, [...a.flags, ...(mvMap.get(`${a.movimento_id}|${a.veiculo_id}`)?.roleta_flags ?? [])]));
  const linhas = filtrados.map((a) => {
    const mv = mvMap.get(`${a.movimento_id}|${a.veiculo_id}`);
    return {
      data_referencia: isoData(a.movimento.data_referencia),
      hora: a.registrado_em,
      data_hora: a.registrado_em,
      numero_ordem: a.veiculo.numero_ordem,
      tipo: TIPO_LABEL[a.veiculo.tipo as TipoVeiculo],
      placa: a.veiculo.placa,
      modelo: a.veiculo.modelo,
      roleta: mv?.roleta !== null && mv?.roleta !== undefined ? Number(mv.roleta) : mv?.roleta_nao_lida_motivo ? `Não lida: ${mv.roleta_nao_lida_motivo}` : null,
      roleta_anterior: num(mv?.roleta_anterior),
      passageiros: mv?.passageiros ?? null,
      movimentos_acumulados: mv?.movimentos_acumulados ?? null,
      arla_l: num(a.arla_l),
      diesel_l: num(a.diesel_l),
      odometro_km: a.odometro_km,
      abastecedor: a.usuario.nome,
      flags: flagTxt([...a.flags, ...(mv?.roleta_flags ?? [])]),
      foto: a.foto_path === 'REMOVIDA' ? null : `${base}/api/fotos/${a.id}`,
      // campos extras configurados pelo admin, uma coluna por campo
      ...Object.fromEntries(cfg.campos_extras.filter((c) => c.tipo !== 'foto').map((c) => [`extra_${c.id}`, formatarExtra({ tipo: c.tipo, unidade: '' }, (a.extras as Record<string, ValorExtra> | null)?.[c.id])])),
      // fotos dos campos extras: link, como a do odômetro
      ...Object.fromEntries(
        cfg.campos_extras.filter(pedeFotoExtra).map((c) => {
          const f = lerFotosExtras(a.fotos_extras)[c.id];
          return [`extra_foto_${c.id}`, f && f.path !== 'REMOVIDA' ? `${base}/api/fotos/${a.id}?campo=${c.id}` : null];
        }),
      ),
      // fotos de contraprova dos campos do sistema ("Exigir foto")
      ...Object.fromEntries(
        sisComFoto.map((id) => {
          const k = chaveFotoSistema(id);
          const f = lerFotosExtras(a.fotos_extras)[k];
          return [`foto_${k}`, f && f.path !== 'REMOVIDA' ? `${base}/api/fotos/${a.id}?campo=${k}` : null];
        }),
      ),
    };
  });
  const tipos: Record<string, TipoCol> = {
    data_referencia: 'data', hora: 'hora', data_hora: 'datahora', roleta: 'inteiro', roleta_anterior: 'inteiro', passageiros: 'inteiro',
    movimentos_acumulados: 'inteiro', arla_l: 'decimal', diesel_l: 'decimal', odometro_km: 'inteiro', foto: 'link',
  };
  // colunas que dependem da configuração (fotos de contraprova e campos criados): no layout "planilha" ficam
  // onde o admin colocou; as que não estão no layout entram no fim (foto nova aparece sem precisar mexer no layout)
  const din = colunasDinamicasR2(cfg);
  const porCampo = new Map(din.map((c) => [c.campo, c]));
  const fixas = new Set(COLUNAS_R2.map((c) => c.campo));
  const cols = (f.layout === 'planilha' ? cfg.r2_layout_planilha : COLUNAS_R2.slice(0, 13)).filter((c) => fixas.has(c.campo) || porCampo.has(c.campo));
  return {
    codigo: 'R2',
    titulo: `${RELATORIOS.R2}${f.layout === 'planilha' ? ' (layout da planilha)' : ''} — ${p.texto}`,
    colunas: [
      ...cols.map((c) => ({ campo: c.campo, titulo: c.titulo, tipo: porCampo.get(c.campo)?.tipo ?? tipos[c.campo] ?? 'texto' })),
      ...din.filter((d) => !cols.some((c) => c.campo === d.campo)),
    ],
    linhas,
  };
}

/** Histórico de situações por veículo (do mais antigo ao mais novo) para contar movimentos seguidos. */
async function historicoSituacoes(ate: string) {
  const movs = await prisma.movimentos.findMany({ where: { data_referencia: { lte: dataDB(ate) } }, orderBy: { data_referencia: 'desc' }, take: 60, select: { id: true, data_referencia: true } });
  const linhas = await prisma.movimento_veiculos.findMany({ where: { movimento_id: { in: movs.map((m) => m.id) } }, select: { movimento_id: true, veiculo_id: true, situacao: true } });
  const mapa = new Map<string, Map<string, string>>();
  for (const l of linhas) {
    if (!mapa.has(l.veiculo_id)) mapa.set(l.veiculo_id, new Map());
    mapa.get(l.veiculo_id)!.set(l.movimento_id, l.situacao);
  }
  return (veiculoId: string, data: string) => {
    const m = mapa.get(veiculoId);
    if (!m) return 0;
    const seq = movs.filter((x) => isoData(x.data_referencia)! <= data).map((x) => m.get(x.id) ?? null);
    return movimentosSeguidosSemAbastecer(seq);
  };
}

async function r3(f: Filtros): Promise<Relatorio> {
  const p = await periodo(f);
  const lista = await prisma.movimento_veiculos.findMany({
    where: { situacao: 'NAO_ABASTECIDO', movimento: p.where, veiculo: filtroVeiculo(f), ...(f.usuario ? { ciencia_por: f.usuario } : {}), ...(f.motivo ? { motivo_id: f.motivo } : {}) },
    include: { veiculo: true, motivo: true, cientista: { select: { nome: true } }, movimento: { select: { data_referencia: true } } },
    orderBy: [{ movimento: { data_referencia: 'asc' } }],
  });
  const seguidos = await historicoSituacoes(p.ate);
  const linhas = ordenarNumero(
    lista.map((l) => ({
      data: isoData(l.movimento.data_referencia)!,
      numero_ordem: l.veiculo.numero_ordem,
      situacao: 'NÃO ABASTECIDO',
      tanque: num(l.veiculo.tanque_diesel_l),
      diario: l.veiculo.abastecimento_diario_obrigatorio ? 'Sim' : 'Não',
      motivo: l.motivo?.descricao ?? '',
      observacao: l.observacao,
      ciencia_por: l.cientista?.nome ?? '',
      ciencia_em: l.ciencia_em,
      roleta: l.roleta !== null ? Number(l.roleta) : l.roleta_nao_lida_motivo ? `Não lida: ${l.roleta_nao_lida_motivo}` : null,
      lote: l.lote_id ? 'Sim' : 'Não',
      seguidos: seguidos(l.veiculo_id, isoData(l.movimento.data_referencia)!),
    })),
  ).sort((a, b) => a.data.localeCompare(b.data));
  return {
    codigo: 'R3',
    titulo: `${RELATORIOS.R3} — ${p.texto}`,
    colunas: [
      { campo: 'data', titulo: 'Data', tipo: 'data' },
      { campo: 'numero_ordem', titulo: 'Nº ordem', tipo: 'texto' },
      { campo: 'situacao', titulo: 'Situação', tipo: 'texto' },
      { campo: 'tanque', titulo: 'Tanque (L)', tipo: 'decimal' },
      { campo: 'diario', titulo: 'Diário obrigatório', tipo: 'texto' },
      { campo: 'motivo', titulo: 'Motivo', tipo: 'texto' },
      { campo: 'observacao', titulo: 'Observação', tipo: 'texto' },
      { campo: 'ciencia_por', titulo: 'Ciência (quem)', tipo: 'texto' },
      { campo: 'ciencia_em', titulo: 'Ciência (quando)', tipo: 'datahora' },
      { campo: 'roleta', titulo: 'Roleta', tipo: 'inteiro' },
      { campo: 'lote', titulo: 'Em lote', tipo: 'texto' },
      { campo: 'seguidos', titulo: 'Movimentos seguidos', tipo: 'inteiro' },
    ],
    linhas,
  };
}

async function r4(f: Filtros): Promise<Relatorio> {
  const p = await periodo(f);
  const veics = await prisma.veiculos.findMany({ where: { ...filtroVeiculo(f) } });
  const ab = await prisma.abastecimentos.groupBy({ by: ['veiculo_id'], where: { movimento: p.where }, _sum: { diesel_l: true, arla_l: true }, _count: { _all: true } });
  const nao = await prisma.movimento_veiculos.groupBy({ by: ['veiculo_id'], where: { movimento: p.where, situacao: 'NAO_ABASTECIDO' }, _count: { _all: true } });
  const pas = await prisma.movimento_veiculos.groupBy({ by: ['veiculo_id'], where: { movimento: p.where }, _sum: { passageiros: true } });
  const ult = await ultimosAbastecimentos();
  const linhas = ordenarNumero(
    veics
      .map((v) => {
        const a = ab.find((x) => x.veiculo_id === v.id);
        const diesel = num(a?._sum.diesel_l) ?? 0;
        const arla = num(a?._sum.arla_l) ?? 0;
        return {
          numero_ordem: v.numero_ordem,
          tipo: TIPO_LABEL[v.tipo as TipoVeiculo],
          ativo: v.ativo ? 'Sim' : 'Não',
          abastecimentos: a?._count._all ?? 0,
          nao_abastecidos: nao.find((x) => x.veiculo_id === v.id)?._count._all ?? 0,
          diesel_l: diesel,
          arla_l: arla,
          arla_pct: diesel ? arla / diesel : null,
          passageiros: pas.find((x) => x.veiculo_id === v.id)?._sum.passageiros ?? 0,
          ultimo: ult.get(v.id) ?? null,
        };
      })
      .filter((l) => l.ativo === 'Sim' || l.abastecimentos || l.nao_abastecidos),
  );
  return {
    codigo: 'R4',
    titulo: `${RELATORIOS.R4} — ${p.texto}`,
    colunas: [
      { campo: 'numero_ordem', titulo: 'Nº ordem', tipo: 'texto' },
      { campo: 'tipo', titulo: 'Tipo', tipo: 'texto' },
      { campo: 'abastecimentos', titulo: 'Abastecimentos', tipo: 'inteiro' },
      { campo: 'nao_abastecidos', titulo: 'Não abastecidos', tipo: 'inteiro' },
      { campo: 'diesel_l', titulo: 'Diesel (L)', tipo: 'decimal' },
      { campo: 'arla_l', titulo: 'ARLA (L)', tipo: 'decimal' },
      { campo: 'arla_pct', titulo: 'ARLA %', tipo: 'pct' },
      { campo: 'passageiros', titulo: 'Passageiros', tipo: 'inteiro' },
      { campo: 'ultimo', titulo: 'Último abastecimento', tipo: 'datahora' },
    ],
    linhas,
  };
}

async function r5(f: Filtros): Promise<Relatorio> {
  const p = await periodo(f);
  const usuarios = await prisma.usuarios.findMany({ where: f.usuario ? { id: f.usuario } : {} });
  const ab = await prisma.abastecimentos.findMany({ where: { movimento: p.where, veiculo: filtroVeiculo(f) }, select: { usuario_id: true, movimento_id: true, diesel_l: true, arla_l: true, flags: true } });
  const marc = await prisma.movimento_veiculos.groupBy({ by: ['ciencia_por'], where: { movimento: p.where, situacao: 'NAO_ABASTECIDO', veiculo: filtroVeiculo(f) }, _count: { _all: true } });
  const linhas = usuarios
    .map((u) => {
      const meus = ab.filter((a) => a.usuario_id === u.id);
      const diesel = meus.reduce((s, a) => s + Number(a.diesel_l), 0);
      return {
        abastecedor: u.nome,
        perfil: ROTULO_PERFIL[u.perfil],
        movimentos: new Set(meus.map((a) => a.movimento_id)).size,
        lancamentos: meus.length,
        diesel_l: Math.round(diesel * 10) / 10,
        arla_l: Math.round(meus.reduce((s, a) => s + (num(a.arla_l) ?? 0), 0) * 10) / 10,
        nao_abastecidos: marc.find((m) => m.ciencia_por === u.id)?._count._all ?? 0,
        correcoes: meus.filter((a) => a.flags.includes('EDITADO')).length,
      };
    })
    .filter((l) => l.lancamentos || l.nao_abastecidos)
    .sort((a, b) => b.lancamentos - a.lancamentos);
  return {
    codigo: 'R5',
    titulo: `${RELATORIOS.R5} — ${p.texto}`,
    colunas: [
      { campo: 'abastecedor', titulo: 'Abastecedor', tipo: 'texto' },
      { campo: 'perfil', titulo: 'Perfil', tipo: 'texto' },
      { campo: 'movimentos', titulo: 'Movimentos trabalhados', tipo: 'inteiro' },
      { campo: 'lancamentos', titulo: 'Lançamentos', tipo: 'inteiro' },
      { campo: 'diesel_l', titulo: 'Diesel (L)', tipo: 'decimal' },
      { campo: 'arla_l', titulo: 'ARLA (L)', tipo: 'decimal' },
      { campo: 'nao_abastecidos', titulo: 'Marcou não abastecido', tipo: 'inteiro' },
      { campo: 'correcoes', titulo: 'Correções', tipo: 'inteiro' },
    ],
    linhas,
  };
}

async function r6(f: Filtros): Promise<Relatorio> {
  const cfg = await obterConfig();
  const veics = await prisma.veiculos.findMany({ where: { ativo: true, ...filtroVeiculo(f) } });
  const ult = await ultimosAbastecimentos();
  const hoje = dataLocalISO(new Date(), env.TZ);
  const ordem = { critico: 0, atencao: 1, ok: 2 } as const;
  const linhas = ordenarNumero(
    veics.map((v) => {
      const u = ult.get(v.id) ?? null;
      const dias = diasSemAbastecer(u ? dataLocalISO(u, env.TZ) : null, hoje);
      const s = u ? situacaoAT(dias, cfg.at_dias_atencao, cfg.at_dias_critico) : situacaoAT(diasSemAbastecer(dataLocalISO(v.criado_em, env.TZ), hoje), cfg.at_dias_atencao, cfg.at_dias_critico);
      return {
        numero_ordem: v.numero_ordem,
        tipo: TIPO_LABEL[v.tipo as TipoVeiculo],
        ultimo: u,
        dias: dias,
        situacao: s === 'critico' ? 'Crítico' : s === 'atencao' ? 'Atenção' : 'OK',
        _s: s,
        _ordem: ordem[s],
      };
    }),
  )
    .filter((l) => !f.situacao || l._s === f.situacao)
    .sort((a, b) => a._ordem - b._ordem || (b.dias ?? 9999) - (a.dias ?? 9999))
    .map(({ _ordem, _s, ...l }) => l);
  return {
    codigo: 'R6',
    titulo: `${RELATORIOS.R6} — posição de ${hoje}`,
    colunas: [
      { campo: 'numero_ordem', titulo: 'Nº ordem', tipo: 'texto' },
      { campo: 'tipo', titulo: 'Tipo', tipo: 'texto' },
      { campo: 'ultimo', titulo: 'Último abastecimento', tipo: 'datahora' },
      { campo: 'dias', titulo: 'Dias', tipo: 'inteiro' },
      { campo: 'situacao', titulo: 'Situação', tipo: 'texto' },
    ],
    linhas,
  };
}

async function r7(f: Filtros): Promise<Relatorio> {
  const p = await periodo(f);
  // aqui toda linha já é uma ocorrência: COM/SEM não se aplicam
  const so7 = f.ocorrencia === 'COM' || f.ocorrencia === 'SEM' ? undefined : f.ocorrencia;
  const mvs = await prisma.movimento_veiculos.findMany({
    where: { movimento: p.where, veiculo: filtroVeiculo(f), roleta_flags: so7 ? { has: so7 } : { isEmpty: false } },
    include: { veiculo: true, movimento: { select: { data_referencia: true } } },
  });
  const abs = await prisma.abastecimentos.findMany({
    where: { movimento: p.where, veiculo: filtroVeiculo(f), flags: so7 ? { has: so7 } : { isEmpty: false }, ...(f.usuario ? { usuario_id: f.usuario } : {}) },
    include: { veiculo: true, usuario: { select: { nome: true } }, movimento: { select: { data_referencia: true } } },
  });
  const nomes = new Map((await prisma.usuarios.findMany({ select: { id: true, nome: true } })).map((u) => [u.id, u.nome]));
  const linhas: Record<string, unknown>[] = [];
  for (const m of mvs) {
    if (f.usuario && m.roleta_lida_por !== f.usuario) continue;
    for (const fl of m.roleta_flags) {
      if (so7 && fl !== so7) continue;
      const detalhe =
        fl === 'ROLETA_NAO_LIDA'
          ? m.roleta_nao_lida_motivo
          : `Leitura ${m.roleta ?? '—'} · anterior ${m.roleta_anterior ?? '—'}${m.passageiros !== null ? ` · Δ ${m.passageiros}` : ''}`;
      linhas.push({ data: isoData(m.movimento.data_referencia), numero_ordem: m.veiculo.numero_ordem, flag: FLAG_LABEL[fl as Flag] ?? fl, detalhe, usuario: nomes.get(m.roleta_lida_por ?? '') ?? '' });
    }
  }
  for (const a of abs) {
    for (const fl of a.flags) {
      if (so7 && fl !== so7) continue;
      const detalhe = fl === 'DIESEL_ALTO' ? `Diesel ${num(a.diesel_l)} L de ${num(a.veiculo.tanque_diesel_l)} L` : fl === 'EDITADO' ? a.justificativa ?? 'Corrigido' : '';
      linhas.push({ data: isoData(a.movimento.data_referencia), numero_ordem: a.veiculo.numero_ordem, flag: FLAG_LABEL[fl as Flag] ?? fl, detalhe, usuario: a.usuario.nome });
    }
  }
  linhas.sort((a, b) => String(a.data).localeCompare(String(b.data)) || String(a.numero_ordem).localeCompare(String(b.numero_ordem), 'pt-BR', { numeric: true }));
  return {
    codigo: 'R7',
    titulo: `${RELATORIOS.R7} — ${p.texto}`,
    colunas: [
      { campo: 'data', titulo: 'Data', tipo: 'data' },
      { campo: 'numero_ordem', titulo: 'Nº ordem', tipo: 'texto' },
      { campo: 'flag', titulo: 'Ocorrência', tipo: 'texto' },
      { campo: 'detalhe', titulo: 'Detalhe', tipo: 'texto' },
      { campo: 'usuario', titulo: 'Usuário', tipo: 'texto' },
    ],
    linhas,
  };
}

async function r8(f: Filtros, base: string): Promise<Relatorio> {
  const p = await periodo(f);
  const cfg = await obterConfig();
  const mvs = await prisma.movimento_veiculos.findMany({
    where: { movimento: p.where, veiculo: { usa_roleta: true, ...filtroVeiculo(f) }, situacao: { not: 'PENDENTE' } },
    include: { veiculo: true, movimento: { select: { data_referencia: true } } },
  });
  // foto de contraprova da roleta ("Exigir foto"): link do lançamento do veículo no movimento
  const comFoto = !!cfg.campos_sistema.roleta.exigir_foto;
  const chave = chaveFotoSistema('roleta');
  const fotoRoleta = new Map<string, string>();
  if (comFoto && mvs.length) {
    const abs = await prisma.abastecimentos.findMany({
      where: { OR: mvs.map((m) => ({ movimento_id: m.movimento_id, veiculo_id: m.veiculo_id })) },
      select: { id: true, movimento_id: true, veiculo_id: true, fotos_extras: true },
    });
    for (const a of abs) {
      const fo = lerFotosExtras(a.fotos_extras)[chave];
      if (fo && fo.path !== 'REMOVIDA') fotoRoleta.set(`${a.movimento_id}|${a.veiculo_id}`, `${base}/api/fotos/${a.id}?campo=${chave}`);
    }
  }
  const linhas = mvs
    .filter((m) => passaOcorrencia(f, m.roleta_flags))
    .map((m) => ({
      numero_ordem: m.veiculo.numero_ordem,
      data: isoData(m.movimento.data_referencia)!,
      leitura: num(m.roleta),
      anterior: num(m.roleta_anterior),
      passageiros: m.passageiros,
      acumulado: m.movimentos_acumulados && m.movimentos_acumulados > 1 ? `Sim (${m.movimentos_acumulados} mov.)` : '',
      situacao: m.roleta === null ? `Não lida: ${m.roleta_nao_lida_motivo ?? ''}` : m.situacao === 'ABASTECIDO' ? 'Abastecido' : 'Não abastecido',
      flags: flagTxt(m.roleta_flags.filter((x) => x !== 'ROLETA_NAO_LIDA')),
      foto_roleta: fotoRoleta.get(`${m.movimento_id}|${m.veiculo_id}`) ?? null,
    }))
    .sort((a, b) => a.numero_ordem.localeCompare(b.numero_ordem, 'pt-BR', { numeric: true }) || a.data.localeCompare(b.data));
  return {
    codigo: 'R8',
    titulo: `${RELATORIOS.R8} — ${p.texto}`,
    colunas: [
      { campo: 'numero_ordem', titulo: 'Nº ordem', tipo: 'texto' },
      { campo: 'data', titulo: 'Data', tipo: 'data' },
      { campo: 'leitura', titulo: 'Leitura', tipo: 'inteiro' },
      { campo: 'anterior', titulo: 'Leitura anterior', tipo: 'inteiro' },
      { campo: 'passageiros', titulo: 'Passageiros (Δ)', tipo: 'inteiro' },
      { campo: 'acumulado', titulo: 'Δ acumulado', tipo: 'texto' },
      { campo: 'situacao', titulo: 'Situação', tipo: 'texto' },
      { campo: 'flags', titulo: 'Observações', tipo: 'texto' },
      ...(comFoto ? [{ campo: 'foto_roleta', titulo: `${cfg.campos_sistema.roleta.rotulo} (foto)`, tipo: 'link' as TipoCol }] : []),
    ],
    linhas,
  };
}

// ------------------------------------------------------------------ exportação

function horaLocal(d: Date) {
  return partesLocais(d, env.TZ);
}
function fmtCSV(v: unknown, tipo: TipoCol): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'string' && tipo !== 'texto' && tipo !== 'link' && tipo !== 'data') return v;
  switch (tipo) {
    case 'decimal':
      return Number(v).toFixed(1).replace('.', ',');
    case 'pct':
      return (Number(v) * 100).toFixed(1).replace('.', ',') + '%';
    case 'inteiro':
      return String(v);
    case 'data': {
      const s = String(v);
      return /^\d{4}-\d{2}-\d{2}/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s;
    }
    case 'datahora':
    case 'hora': {
      const p = horaLocal(new Date(v as string));
      const h = `${String(p.hora).padStart(2, '0')}:${String(p.minuto).padStart(2, '0')}`;
      return tipo === 'hora' ? h : `${String(p.dia).padStart(2, '0')}/${String(p.mes).padStart(2, '0')}/${p.ano} ${h}`;
    }
    default:
      return String(v);
  }
}

export function gerarCSV(r: Relatorio): string {
  const esc = (s: string) => (/[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const linhas = [r.colunas.map((c) => esc(c.titulo)).join(';')];
  for (const l of [...r.linhas, ...(r.totais ? [r.totais] : [])]) linhas.push(r.colunas.map((c) => esc(fmtCSV(l[c.campo], c.tipo))).join(';'));
  return '﻿' + linhas.join('\r\n') + '\r\n';
}

export async function gerarXLSX(r: Relatorio, nomeApp: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = nomeApp;
  wb.created = new Date();
  const ws = wb.addWorksheet(r.codigo, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = r.colunas.map((c) => ({
    header: c.titulo,
    key: c.campo,
    width: Math.max(10, Math.min(48, c.titulo.length + 4, c.tipo === 'texto' || c.tipo === 'link' ? 28 : 16)),
    style: {
      numFmt:
        c.tipo === 'decimal' ? '#,##0.0' : c.tipo === 'pct' ? '0.0%' : c.tipo === 'inteiro' ? '0' : c.tipo === 'data' ? 'dd/mm/yyyy' : c.tipo === 'datahora' ? 'dd/mm/yyyy hh:mm' : c.tipo === 'hora' ? 'hh:mm' : undefined,
    },
  }));
  const conv = (v: unknown, tipo: TipoCol) => {
    if (v === null || v === undefined || v === '') return null;
    if (tipo === 'data') {
      const s = String(v);
      return /^\d{4}-\d{2}-\d{2}/.test(s) ? new Date(`${s.slice(0, 10)}T00:00:00Z`) : s;
    }
    if (tipo === 'datahora' || tipo === 'hora') {
      // Excel não tem fuso: grava o horário local "de parede"
      const p = horaLocal(new Date(v as string));
      return new Date(Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto));
    }
    if (tipo === 'link') return { text: 'foto', hyperlink: String(v) };
    if ((tipo === 'decimal' || tipo === 'inteiro' || tipo === 'pct') && typeof v !== 'string') return Number(v);
    return v;
  };
  for (const l of [...r.linhas, ...(r.totais ? [r.totais] : [])]) {
    ws.addRow(Object.fromEntries(r.colunas.map((c) => [c.campo, conv(l[c.campo], c.tipo)])));
  }
  const cab = ws.getRow(1);
  cab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cab.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
  cab.alignment = { vertical: 'middle', wrapText: true };
  cab.height = 30;
  if (r.totais) ws.getRow(ws.rowCount).font = { bold: true };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: r.colunas.length } };
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

function baseUrl(req: FastifyRequest) {
  return `${req.protocol}://${req.headers.host ?? 'localhost'}`;
}

export async function gerarRelatorio(codigo: string, f: Filtros, base: string): Promise<Relatorio> {
  switch (codigo) {
    case 'R1': return r1(f);
    case 'R2': return r2(f, base);
    case 'R3': return r3(f);
    case 'R4': return r4(f);
    case 'R5': return r5(f);
    case 'R6': return r6(f);
    case 'R7': return r7(f);
    case 'R8': return r8(f, base);
    default: throw erro(404, 'NAO_ENCONTRADO', 'Relatório não encontrado.');
  }
}

export async function relatoriosRotas(app: FastifyInstance) {
  app.get('/api/relatorios', { config: { admin: true, leitura: true } }, async () => Object.entries(RELATORIOS).map(([codigo, titulo]) => ({ codigo, titulo })));

  app.get<{ Params: { codigo: string } }>('/api/relatorios/:codigo', { config: { admin: true, leitura: true } }, async (req, reply) => {
    const f = filtrosSchema.parse(req.query);
    const codigo = req.params.codigo.toUpperCase();
    const r = await gerarRelatorio(codigo, f, baseUrl(req));
    const nome = `${codigo}_${RELATORIOS[codigo].normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase()}_${f.de ?? ''}_${f.ate ?? ''}`.replace(/:/g, 'h').replace(/_+$/, '');
    if (f.formato === 'csv') {
      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename="${nome}.csv"`);
      return gerarCSV(r);
    }
    if (f.formato === 'xlsx') {
      const cfg = await obterConfig();
      reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      reply.header('Content-Disposition', `attachment; filename="${nome}.xlsx"`);
      return reply.send(await gerarXLSX(r, cfg.aparencia.nome_app));
    }
    return r;
  });
}
