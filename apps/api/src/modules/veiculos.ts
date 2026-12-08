import type { FastifyInstance } from 'fastify';
import type { Prisma, veiculos } from '@prisma/client';
import { z } from 'zod';
import {
  dataLocalISO,
  diasSemAbastecer,
  parseBoolCSV,
  parseDecimalBR,
  situacaoAT,
  TIPOS_VEICULO,
  veiculoEditarSchema,
  veiculoSchema,
  type VeiculoEntrada,
} from '@cbh/shared';
import { prisma } from '../db';
import { env } from '../env';
import { auditar } from '../lib/auditoria';
import { obterConfig } from '../lib/config';
import { erro, isUniqueViolation } from '../lib/erros';
import { dataDB, isoData, num, ordenarNumero } from '../lib/util';
import { usuarioDe } from '../plugins/auth';
import { sincronizarVeiculoNoMovimento, ultimosAbastecimentos } from '../services/movimentos';

export function serializarVeiculo(v: veiculos) {
  return {
    ...v,
    tanque_diesel_l: num(v.tanque_diesel_l),
    tanque_arla_l: num(v.tanque_arla_l),
  };
}

const CAMPOS_CSV = [
  'numero_ordem',
  'placa',
  'tipo',
  'modelo',
  'tanque_diesel_l',
  'tanque_arla_l',
  'usa_roleta',
  'usa_arla',
  'abastecimento_diario_obrigatorio',
  'controla_pendencia',
  'ativo',
] as const;

function dividirLinha(linha: string, sep: string): string[] {
  const out: string[] = [];
  let atual = '';
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (c === '"') {
      if (aspas && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else aspas = !aspas;
    } else if (c === sep && !aspas) {
      out.push(atual);
      atual = '';
    } else atual += c;
  }
  out.push(atual);
  return out.map((s) => s.trim());
}

interface LinhaImport {
  linha: number;
  numero_ordem: string;
  status: 'nova' | 'atualizada' | 'sem_mudanca' | 'erro';
  erros: string[];
  mudancas?: string[];
  dados?: VeiculoEntrada;
}

export async function analisarCSV(texto: string): Promise<LinhaImport[]> {
  const cfg = await obterConfig();
  const linhas = texto.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (!linhas.length) throw erro(400, 'VALIDACAO', 'Arquivo vazio.');
  const sep = linhas[0].includes(';') ? ';' : ',';
  const cab = dividirLinha(linhas[0], sep).map((c) => c.toLowerCase());
  const faltam = ['numero_ordem', 'tipo', 'tanque_diesel_l'].filter((c) => !cab.includes(c));
  if (faltam.length) throw erro(400, 'VALIDACAO', `Cabeçalho sem as colunas: ${faltam.join(', ')}.`);
  const existentes = new Map((await prisma.veiculos.findMany()).map((v) => [v.numero_ordem, v]));
  const vistos = new Set<string>();
  const res: LinhaImport[] = [];
  for (let i = 1; i < linhas.length; i++) {
    const cols = dividirLinha(linhas[i], sep);
    const get = (c: string) => {
      const idx = cab.indexOf(c);
      return idx >= 0 ? cols[idx] ?? '' : undefined;
    };
    const errosL: string[] = [];
    const numero = (get('numero_ordem') ?? '').trim();
    const tipoTxt = (get('tipo') ?? '').trim().toUpperCase().replace('Ô', 'O').replace('Á', 'A');
    const tipo = (TIPOS_VEICULO as readonly string[]).includes(tipoTxt) ? (tipoTxt as VeiculoEntrada['tipo']) : null;
    if (!tipo) errosL.push(`tipo inválido "${get('tipo') ?? ''}" (use ONIBUS, APOIO ou MAQUINA)`);
    const padrao = tipo ? cfg.tipos_padrao[tipo] : { usa_roleta: false, usa_arla: false, controla_pendencia: true };
    const bool = (c: string, p: boolean) => {
      const v = get(c);
      if (v === undefined || v === '') return p;
      const b = parseBoolCSV(v);
      if (b === null) {
        errosL.push(`${c}: valor "${v}" inválido (use S/N)`);
        return p;
      }
      return b;
    };
    const tanque = parseDecimalBR(get('tanque_diesel_l'));
    const tanqueArlaTxt = get('tanque_arla_l');
    const tanqueArla = tanqueArlaTxt ? parseDecimalBR(tanqueArlaTxt) : null;
    if (tanqueArlaTxt && tanqueArla === null) errosL.push('tanque_arla_l inválido');
    const bruto = {
      numero_ordem: numero,
      placa: get('placa') || null,
      tipo: tipo ?? 'ONIBUS',
      modelo: get('modelo') || null,
      tanque_diesel_l: tanque ?? Number.NaN,
      tanque_arla_l: tanqueArla,
      usa_roleta: bool('usa_roleta', padrao.usa_roleta),
      usa_arla: bool('usa_arla', padrao.usa_arla),
      abastecimento_diario_obrigatorio: bool('abastecimento_diario_obrigatorio', (tanque ?? 0) >= cfg.diario_obrigatorio_tanque_min),
      controla_pendencia: bool('controla_pendencia', padrao.controla_pendencia),
      ativo: bool('ativo', true),
      observacao: get('observacao') || null,
    };
    const v = veiculoSchema.safeParse(bruto);
    if (!v.success) for (const iss of v.error.issues) errosL.push(`${iss.path.join('.')}: ${iss.message}`);
    if (numero && vistos.has(numero)) errosL.push('nº de ordem repetido no arquivo');
    vistos.add(numero);
    if (errosL.length || !v.success) {
      res.push({ linha: i + 1, numero_ordem: numero, status: 'erro', erros: errosL });
      continue;
    }
    const atual = existentes.get(numero);
    if (!atual) {
      res.push({ linha: i + 1, numero_ordem: numero, status: 'nova', erros: [], dados: v.data });
      continue;
    }
    const mudancas: string[] = [];
    const s = serializarVeiculo(atual) as unknown as Record<string, unknown>;
    for (const [k, val] of Object.entries(v.data)) {
      if (k === 'observacao' && get('observacao') === undefined) continue;
      if ((s[k] ?? null) !== (val ?? null)) mudancas.push(`${k}: ${s[k] ?? '—'} → ${val ?? '—'}`);
    }
    res.push({ linha: i + 1, numero_ordem: numero, status: mudancas.length ? 'atualizada' : 'sem_mudanca', erros: [], mudancas, dados: v.data });
  }
  return res;
}

export async function veiculosRotas(app: FastifyInstance) {
  const admin = { config: { admin: true } };

  app.get('/api/veiculos', async (req) => {
    const q = z
      .object({ q: z.string().optional(), tipo: z.enum(TIPOS_VEICULO).optional(), ativo: z.enum(['true', 'false', 'todos']).optional() })
      .parse(req.query);
    const cfg = await obterConfig();
    const where: Prisma.veiculosWhereInput = {};
    if (q.tipo) where.tipo = q.tipo;
    if (q.ativo !== 'todos') where.ativo = q.ativo === 'false' ? false : true;
    if (q.q) where.OR = [{ numero_ordem: { contains: q.q } }, { placa: { contains: q.q, mode: 'insensitive' } }, { modelo: { contains: q.q, mode: 'insensitive' } }];
    const [lista, ultimos] = await Promise.all([prisma.veiculos.findMany({ where }), ultimosAbastecimentos()]);
    const hoje = dataLocalISO(new Date(), env.TZ);
    return ordenarNumero(lista.map(serializarVeiculo)).map((v) => {
      const u = ultimos.get(v.id) ?? null;
      const dias = diasSemAbastecer(u ? dataLocalISO(u, env.TZ) : null, hoje);
      return { ...v, ultimo_abastecimento: u, dias_sem_abastecer: dias, situacao_at: situacaoAT(dias, cfg.at_dias_atencao, cfg.at_dias_critico) };
    });
  });

  app.post('/api/veiculos', admin, async (req, reply) => {
    const eu = usuarioDe(req);
    const d = veiculoSchema.parse(req.body);
    try {
      const v = await prisma.$transaction(async (tx) => {
        const v = await tx.veiculos.create({ data: d });
        await sincronizarVeiculoNoMovimento(tx, v);
        await auditar(tx, { entidade: 'veiculo', entidade_id: v.id, acao: 'CRIAR', depois: d, usuario_id: eu.id });
        return v;
      });
      return reply.status(201).send(serializarVeiculo(v));
    } catch (e) {
      if (isUniqueViolation(e)) throw erro(409, 'CONFLITO', `O nº de ordem ${d.numero_ordem} já existe.`, { campos: { numero_ordem: 'Já existe' } });
      throw e;
    }
  });

  app.patch<{ Params: { id: string } }>('/api/veiculos/:id', admin, async (req) => {
    const eu = usuarioDe(req);
    const d = veiculoEditarSchema.parse(req.body);
    const antes = await prisma.veiculos.findUnique({ where: { id: req.params.id } });
    if (!antes) throw erro(404, 'NAO_ENCONTRADO', 'Veículo não encontrado.');
    try {
      const v = await prisma.$transaction(async (tx) => {
        const v = await tx.veiculos.update({ where: { id: antes.id }, data: d });
        await sincronizarVeiculoNoMovimento(tx, v);
        await auditar(tx, { entidade: 'veiculo', entidade_id: v.id, acao: 'EDITAR', antes: serializarVeiculo(antes), depois: d, usuario_id: eu.id });
        return v;
      });
      return serializarVeiculo(v);
    } catch (e) {
      if (isUniqueViolation(e)) throw erro(409, 'CONFLITO', 'Esse nº de ordem já existe.', { campos: { numero_ordem: 'Já existe' } });
      throw e;
    }
  });

  // Não excluir veículo com lançamentos — só inativar
  app.delete<{ Params: { id: string } }>('/api/veiculos/:id', admin, async (req) => {
    const eu = usuarioDe(req);
    const v = await prisma.veiculos.findUnique({ where: { id: req.params.id } });
    if (!v) throw erro(404, 'NAO_ENCONTRADO', 'Veículo não encontrado.');
    const usos = await prisma.movimento_veiculos.count({ where: { veiculo_id: v.id, situacao: { not: 'PENDENTE' } } });
    if (usos) throw erro(409, 'CONFLITO', 'Veículo com histórico não pode ser excluído. Inative-o.');
    await prisma.$transaction(async (tx) => {
      await tx.movimento_veiculos.deleteMany({ where: { veiculo_id: v.id } });
      await tx.veiculos.delete({ where: { id: v.id } });
      await auditar(tx, { entidade: 'veiculo', entidade_id: v.id, acao: 'EXCLUIR', antes: serializarVeiculo(v), usuario_id: eu.id });
    });
    return { ok: true };
  });

  app.post('/api/veiculos/importar', admin, async (req) => {
    const eu = usuarioDe(req);
    const confirmar = (req.query as { confirmar?: string }).confirmar === 'true';
    let texto = '';
    if (req.isMultipart()) {
      const f = await req.file();
      if (!f) throw erro(400, 'VALIDACAO', 'Envie o arquivo CSV.');
      texto = (await f.toBuffer()).toString('utf8');
    } else {
      texto = z.object({ csv: z.string().min(1) }).parse(req.body).csv;
    }
    const linhas = await analisarCSV(texto);
    const resumo = {
      novas: linhas.filter((l) => l.status === 'nova').length,
      atualizadas: linhas.filter((l) => l.status === 'atualizada').length,
      sem_mudanca: linhas.filter((l) => l.status === 'sem_mudanca').length,
      erros: linhas.filter((l) => l.status === 'erro').length,
    };
    if (!confirmar) return { confirmado: false, resumo, linhas: linhas.map(({ dados: _d, ...l }) => l) };
    if (resumo.erros) throw erro(400, 'VALIDACAO', `Corrija as ${resumo.erros} linha(s) com erro antes de importar.`, { resumo });
    await prisma.$transaction(
      async (tx) => {
        for (const l of linhas) {
          if (l.status !== 'nova' && l.status !== 'atualizada') continue;
          const v = await tx.veiculos.upsert({ where: { numero_ordem: l.numero_ordem }, create: l.dados!, update: l.dados! });
          await sincronizarVeiculoNoMovimento(tx, v);
        }
        await auditar(tx, { entidade: 'veiculo', acao: 'IMPORTAR_CSV', depois: resumo, usuario_id: eu.id });
      },
      { timeout: 60_000 },
    );
    return { confirmado: true, resumo };
  });

  app.get<{ Params: { id: string } }>('/api/veiculos/:id/historico', admin, async (req) => {
    const q = z.object({ de: z.string().optional(), ate: z.string().optional() }).parse(req.query);
    const v = await prisma.veiculos.findUnique({ where: { id: req.params.id } });
    if (!v) throw erro(404, 'NAO_ENCONTRADO', 'Veículo não encontrado.');
    const filtroData: Prisma.DateTimeFilter = {};
    if (q.de) filtroData.gte = dataDB(q.de);
    if (q.ate) filtroData.lte = dataDB(q.ate);
    const linhas = await prisma.movimento_veiculos.findMany({
      where: { veiculo_id: v.id, movimento: { data_referencia: filtroData } },
      include: { movimento: true, motivo: true, cientista: { select: { nome: true } } },
      orderBy: { movimento: { data_referencia: 'desc' } },
      take: 120,
    });
    const abast = await prisma.abastecimentos.findMany({
      where: { veiculo_id: v.id, movimento_id: { in: linhas.map((l) => l.movimento_id) } },
      include: { usuario: { select: { nome: true } } },
    });
    const porMov = new Map(abast.map((a) => [a.movimento_id, a]));
    const auditorias = await prisma.auditoria.findMany({
      where: { entidade: 'abastecimento', entidade_id: { in: abast.map((a) => a.id) }, acao: 'CORRIGIR' },
      orderBy: { em: 'desc' },
    });
    return {
      veiculo: serializarVeiculo(v),
      historico: linhas.map((l) => {
        const a = porMov.get(l.movimento_id);
        return {
          data_referencia: isoData(l.movimento.data_referencia),
          situacao: l.situacao,
          abastecimento_id: a?.id ?? null,
          diesel_l: num(a?.diesel_l),
          arla_l: num(a?.arla_l),
          abastecedor: a?.usuario.nome ?? null,
          registrado_em: a?.registrado_em ?? null,
          roleta: num(l.roleta),
          passageiros: l.passageiros,
          movimentos_acumulados: l.movimentos_acumulados,
          roleta_nao_lida_motivo: l.roleta_nao_lida_motivo,
          motivo: l.motivo?.descricao ?? null,
          ciencia_por_nome: l.cientista?.nome ?? null,
          flags: [...(a?.flags ?? []), ...l.roleta_flags],
        };
      }),
      correcoes: auditorias.map((x) => ({ abastecimento_id: x.entidade_id, em: x.em, antes: x.antes, depois: x.depois, justificativa: x.justificativa })),
    };
  });
}
