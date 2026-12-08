import type { FastifyInstance } from 'fastify';
import type { Prisma, veiculos } from '@prisma/client';
import ExcelJS from 'exceljs';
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

/** Colunas da planilha modelo (títulos amigáveis) — o import aceita estes títulos ou os nomes técnicos. */
export const COLUNAS_PLANILHA: { campo: string; titulo: string; largura: number; lista?: string; dica: string }[] = [
  { campo: 'numero_ordem', titulo: 'Nº de ordem', largura: 13, dica: 'Obrigatório. Número do carro (ex.: 30101). Se já existir, o cadastro é atualizado.' },
  { campo: 'tipo', titulo: 'Tipo', largura: 12, lista: '"Ônibus,Apoio,Máquina"', dica: 'Obrigatório. Ônibus, Apoio ou Máquina.' },
  { campo: 'placa', titulo: 'Placa', largura: 11, dica: 'Opcional.' },
  { campo: 'modelo', titulo: 'Modelo', largura: 34, dica: 'Opcional. Carroceria · chassi.' },
  { campo: 'tanque_diesel_l', titulo: 'Tanque diesel (L)', largura: 17, dica: 'Obrigatório. Capacidade em litros.' },
  { campo: 'tanque_arla_l', titulo: 'Tanque ARLA (L)', largura: 16, dica: 'Opcional. Capacidade em litros.' },
  { campo: 'usa_roleta', titulo: 'Tem roleta', largura: 11, lista: '"S,N"', dica: 'S ou N. Vazio = padrão do tipo.' },
  { campo: 'usa_arla', titulo: 'Usa ARLA', largura: 10, lista: '"S,N"', dica: 'S ou N. Vazio = padrão do tipo.' },
  { campo: 'abastecimento_diario_obrigatorio', titulo: 'Diário obrigatório', largura: 18, lista: '"S,N"', dica: 'S ou N. Vazio = S para tanque a partir de 600 L.' },
  { campo: 'controla_pendencia', titulo: 'Entra na lista diária', largura: 20, lista: '"S,N"', dica: 'S ou N. Aparece no quadro e conta no progresso. Vazio = padrão do tipo.' },
  { campo: 'ativo', titulo: 'Ativo', largura: 8, lista: '"S,N"', dica: 'S ou N. Vazio = S.' },
  { campo: 'observacao', titulo: 'Observação', largura: 30, dica: 'Opcional.' },
];

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const chave = (t: string) => semAcento(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const ALIAS = new Map<string, string>();
for (const c of COLUNAS_PLANILHA) {
  ALIAS.set(chave(c.campo), c.campo);
  ALIAS.set(chave(c.titulo), c.campo);
}
for (const [a, c] of [['numero', 'numero_ordem'], ['n ordem', 'numero_ordem'], ['no de ordem', 'numero_ordem'], ['prefixo', 'numero_ordem'], ['roleta', 'usa_roleta'], ['arla', 'usa_arla'], ['diario', 'abastecimento_diario_obrigatorio'], ['lista diaria', 'controla_pendencia'], ['tanque diesel', 'tanque_diesel_l'], ['tanque arla', 'tanque_arla_l']] as const) ALIAS.set(a, c);

/** Converte o arquivo enviado (CSV em UTF-8/ANSI ou XLSX) em cabeçalho + linhas de texto. */
export async function lerArquivoVeiculos(buf: Buffer): Promise<{ cab: string[]; linhas: { n: number; cols: string[] }[] }> {
  const ehZip = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;
  if (ehZip) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
    } catch {
      throw erro(400, 'VALIDACAO', 'Não consegui ler a planilha. Salve como Excel (.xlsx) ou CSV.');
    }
    const ws = wb.worksheets.find((w) => chave(w.name).startsWith('veiculo')) ?? wb.worksheets[0];
    if (!ws) throw erro(400, 'VALIDACAO', 'Planilha vazia.');
    const texto = (v: ExcelJS.CellValue): string => {
      if (v === null || v === undefined) return '';
      if (typeof v === 'number') return String(v).replace('.', ',');
      if (typeof v === 'boolean') return v ? 'S' : 'N';
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      if (typeof v === 'object') {
        if ('result' in v) return texto(v.result as ExcelJS.CellValue);
        if ('richText' in v) return v.richText.map((r) => r.text).join('');
        if ('text' in v) return String(v.text);
      }
      return String(v).trim();
    };
    const linhas: { n: number; cols: string[] }[] = [];
    let cab: string[] | null = null;
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const vals: string[] = [];
      for (let c = 1; c <= Math.max(row.cellCount, COLUNAS_PLANILHA.length); c++) vals.push(texto(row.getCell(c).value));
      if (!cab) {
        cab = vals;
        return;
      }
      if (vals.some((x) => x !== '')) linhas.push({ n, cols: vals });
    });
    return { cab: cab ?? [], linhas };
  }
  let t = new TextDecoder('utf-8').decode(buf);
  if (t.includes('\uFFFD')) t = new TextDecoder('windows-1252').decode(buf);
  return lerCSV(t);
}

function lerCSV(texto: string) {
  const brutas = texto.replace(/^\uFEFF/, '').split(/\r?\n/);
  const naoVazias = brutas.map((l, i) => ({ l, n: i + 1 })).filter((x) => x.l.trim() !== '');
  if (!naoVazias.length) throw erro(400, 'VALIDACAO', 'Arquivo vazio.');
  const sep = naoVazias[0].l.includes(';') ? ';' : naoVazias[0].l.includes('\t') ? '\t' : ',';
  return { cab: dividirLinha(naoVazias[0].l, sep), linhas: naoVazias.slice(1).map((x) => ({ n: x.n, cols: dividirLinha(x.l, sep) })) };
}

export async function analisarCSV(texto: string): Promise<LinhaImport[]> {
  const { cab, linhas } = lerCSV(texto);
  return analisarLinhas(cab, linhas);
}

export async function analisarLinhas(cabBruto: string[], linhas: { n: number; cols: string[] }[]): Promise<LinhaImport[]> {
  const cfg = await obterConfig();
  const cab = cabBruto.map((c) => ALIAS.get(chave(c.replace(/\*/g, ''))) ?? chave(c));
  const faltam = ['numero_ordem', 'tipo', 'tanque_diesel_l'].filter((c) => !cab.includes(c));
  if (faltam.length) {
    const nomes = faltam.map((f) => COLUNAS_PLANILHA.find((c) => c.campo === f)?.titulo ?? f);
    throw erro(400, 'VALIDACAO', `A primeira linha precisa ter as colunas: ${nomes.join(', ')}. Use a planilha modelo.`);
  }
  if (!linhas.length) throw erro(400, 'VALIDACAO', 'Nenhum veículo na planilha (só o cabeçalho).');
  const existentes = new Map((await prisma.veiculos.findMany()).map((v) => [v.numero_ordem, v]));
  const vistos = new Set<string>();
  const res: LinhaImport[] = [];
  for (const { n, cols } of linhas) {
    const get = (c: string) => {
      const idx = cab.indexOf(c);
      return idx >= 0 ? (cols[idx] ?? '').trim() : undefined;
    };
    const errosL: string[] = [];
    const numero = (get('numero_ordem') ?? '').replace(/,0+$/, '').trim();
    const tipoTxt = semAcento(get('tipo') ?? '').trim().toUpperCase();
    const tipo = (TIPOS_VEICULO as readonly string[]).includes(tipoTxt) ? (tipoTxt as VeiculoEntrada['tipo']) : null;
    if (!tipo) errosL.push(`tipo inválido "${get('tipo') ?? ''}" (use Ônibus, Apoio ou Máquina)`);
    const padrao = tipo ? cfg.tipos_padrao[tipo] : { usa_roleta: false, usa_arla: false, controla_pendencia: true };
    const bool = (c: string, p: boolean) => {
      const v = get(c);
      if (v === undefined || v === '') return p;
      const b = parseBoolCSV(v);
      if (b === null) {
        errosL.push(`${COLUNAS_PLANILHA.find((x) => x.campo === c)?.titulo ?? c}: valor "${v}" inválido (use S ou N)`);
        return p;
      }
      return b;
    };
    const tanque = parseDecimalBR(get('tanque_diesel_l'));
    const tanqueArlaTxt = get('tanque_arla_l');
    const tanqueArla = tanqueArlaTxt ? parseDecimalBR(tanqueArlaTxt) : null;
    if (tanqueArlaTxt && tanqueArla === null) errosL.push('Tanque ARLA inválido');
    const bruto = {
      numero_ordem: numero,
      placa: get('placa') ? get('placa')!.toUpperCase() : null,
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
    if (!v.success) {
      for (const iss of v.error.issues) {
        const campo = String(iss.path[0] ?? '');
        const titulo = COLUNAS_PLANILHA.find((x) => x.campo === campo)?.titulo ?? campo;
        errosL.push(campo === 'tanque_diesel_l' && Number.isNaN(bruto.tanque_diesel_l) ? 'Tanque diesel vazio ou inválido' : `${titulo}: ${iss.message}`);
      }
    }
    if (numero && vistos.has(numero)) errosL.push('nº de ordem repetido no arquivo');
    vistos.add(numero);
    if (errosL.length || !v.success) {
      res.push({ linha: n, numero_ordem: numero, status: 'erro', erros: errosL });
      continue;
    }
    const atual = existentes.get(numero);
    if (!atual) {
      res.push({ linha: n, numero_ordem: numero, status: 'nova', erros: [], dados: v.data });
      continue;
    }
    const mudancas: string[] = [];
    const s = serializarVeiculo(atual) as unknown as Record<string, unknown>;
    for (const [k, val] of Object.entries(v.data)) {
      if (k === 'observacao' && get('observacao') === undefined) continue;
      if ((s[k] ?? null) !== (val ?? null)) mudancas.push(`${k}: ${s[k] ?? '—'} → ${val ?? '—'}`);
    }
    res.push({ linha: n, numero_ordem: numero, status: mudancas.length ? 'atualizada' : 'sem_mudanca', erros: [], mudancas, dados: v.data });
  }
  return res;
}

/** Planilha modelo (vazia) ou com a frota atual, no mesmo formato aceito pela importação. */
async function planilhaVeiculos(comFrota: boolean) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'CBH Abastecimento';
  const ws = wb.addWorksheet('Veículos', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLUNAS_PLANILHA.map((c) => ({ header: c.titulo, key: c.campo, width: c.largura }));
  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: 'FF14110A' } };
  h.height = 22;
  h.alignment = { vertical: 'middle' };
  COLUNAS_PLANILHA.forEach((c, i) => {
    const cell = h.getCell(i + 1);
    const obrig = ['numero_ordem', 'tipo', 'tanque_diesel_l'].includes(c.campo);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: obrig ? 'FFF5B400' : 'FFE9E7DF' } };
    cell.note = c.dica;
  });
  const LIM = 2000;
  // dataValidations existe no exceljs 4, mas não está nas tipagens
  const val = (ws as unknown as { dataValidations: { add: (faixa: string, v: object) => void } }).dataValidations;
  const letra = (i: number) => String.fromCharCode(65 + i);
  COLUNAS_PLANILHA.forEach((c, i) => {
    const faixa = `${letra(i)}2:${letra(i)}${LIM}`;
    if (c.lista) val.add(faixa, { type: 'list', allowBlank: true, formulae: [c.lista], showErrorMessage: true, errorTitle: c.titulo, error: c.dica });
    if (c.campo === 'tanque_diesel_l' || c.campo === 'tanque_arla_l')
      val.add(faixa, { type: 'decimal', operator: 'between', allowBlank: c.campo !== 'tanque_diesel_l', formulae: [1, 5000], showErrorMessage: true, errorTitle: c.titulo, error: 'Informe a capacidade em litros (1 a 5000).' });
    if (c.campo === 'numero_ordem' || c.campo === 'placa') ws.getColumn(i + 1).numFmt = '@';
  });
  if (comFrota) {
    const TIPO: Record<string, string> = { ONIBUS: 'Ônibus', APOIO: 'Apoio', MAQUINA: 'Máquina' };
    const sn = (b: boolean) => (b ? 'S' : 'N');
    for (const v of ordenarNumero(await prisma.veiculos.findMany())) {
      ws.addRow({
        numero_ordem: v.numero_ordem, tipo: TIPO[v.tipo], placa: v.placa ?? '', modelo: v.modelo ?? '',
        tanque_diesel_l: num(v.tanque_diesel_l), tanque_arla_l: num(v.tanque_arla_l) ?? '',
        usa_roleta: sn(v.usa_roleta), usa_arla: sn(v.usa_arla), abastecimento_diario_obrigatorio: sn(v.abastecimento_diario_obrigatorio),
        controla_pendencia: sn(v.controla_pendencia), ativo: sn(v.ativo), observacao: v.observacao ?? '',
      });
    }
  }
  const ins = wb.addWorksheet('Instruções');
  ins.columns = [{ width: 26 }, { width: 90 }];
  ins.addRow(['Como usar']).font = { bold: true, size: 14 };
  for (const t of [
    '1. Preencha a aba "Veículos": uma linha por veículo, sem mudar a primeira linha (cabeçalho).',
    '2. Colunas amarelas são obrigatórias. As demais podem ficar vazias (usam o padrão do tipo, definido em Configurações > Tipos de veículo).',
    '3. Salve e envie em Cadastros > Veículos > Importar planilha. Os veículos são cadastrados na hora.',
    '4. Nº de ordem que já existe é atualizado. Linhas com erro são ignoradas e listadas na tela, com o motivo.',
  ]) ins.addRow([t]);
  ins.addRow([]);
  ins.addRow(['Coluna', 'O que preencher']).font = { bold: true };
  for (const c of COLUNAS_PLANILHA) ins.addRow([c.titulo, c.dica]);
  ins.addRow([]);
  ins.addRow(['Exemplos (não são importados)']).font = { bold: true };
  ins.addRow(['30101 · Ônibus · 300 L', 'ARLA 40 L · roleta S · ARLA S · diário N · lista S']);
  ins.addRow(['40012 · Ônibus · 600 L', 'Articulado: diário obrigatório S']);
  ins.addRow(['80001 · Apoio · 150 L', 'Socorro: sem roleta, entra na lista diária']);
  ins.addRow(['90010 · Máquina · 80 L', 'Gerador: não entra na lista diária (lança quando abastecer)']);
  return Buffer.from(await wb.xlsx.writeBuffer());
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

  app.get('/api/veiculos/planilha', admin, async (req, reply) => {
    const frota = (req.query as { frota?: string }).frota === '1';
    const buf = await planilhaVeiculos(frota);
    const nome = frota ? `frota-${dataLocalISO(new Date(), env.TZ)}.xlsx` : 'veiculos-modelo.xlsx';
    return reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', `attachment; filename="${nome}"`)
      .send(buf);
  });

  /**
   * Importação de veículos (planilha .xlsx ou CSV).
   * - confirmar=false: só prévia.
   * - confirmar=true: grava; com parcial=true grava as linhas válidas e devolve as com erro (importação direta da tela).
   */
  app.post('/api/veiculos/importar', admin, async (req) => {
    const eu = usuarioDe(req);
    const q = req.query as { confirmar?: string; parcial?: string };
    const confirmar = q.confirmar === 'true';
    const parcial = q.parcial === 'true';
    let lido: Awaited<ReturnType<typeof lerArquivoVeiculos>>;
    if (req.isMultipart()) {
      const f = await req.file();
      if (!f) throw erro(400, 'VALIDACAO', 'Envie a planilha.');
      lido = await lerArquivoVeiculos(await f.toBuffer());
    } else {
      lido = await lerArquivoVeiculos(Buffer.from(z.object({ csv: z.string().min(1) }).parse(req.body).csv, 'utf8'));
    }
    const linhas = await analisarLinhas(lido.cab, lido.linhas);
    const resumo = {
      novas: linhas.filter((l) => l.status === 'nova').length,
      atualizadas: linhas.filter((l) => l.status === 'atualizada').length,
      sem_mudanca: linhas.filter((l) => l.status === 'sem_mudanca').length,
      erros: linhas.filter((l) => l.status === 'erro').length,
    };
    const semDados = linhas.map(({ dados: _d, ...l }) => l);
    if (!confirmar) return { confirmado: false, resumo, linhas: semDados };
    if (resumo.erros && !parcial) throw erro(400, 'VALIDACAO', `Corrija as ${resumo.erros} linha(s) com erro antes de importar.`, { resumo });
    if (resumo.novas + resumo.atualizadas) {
      await prisma.$transaction(
        async (tx) => {
          for (const l of linhas) {
            if (l.status !== 'nova' && l.status !== 'atualizada') continue;
            const v = await tx.veiculos.upsert({ where: { numero_ordem: l.numero_ordem }, create: l.dados!, update: l.dados! });
            await sincronizarVeiculoNoMovimento(tx, v);
          }
          await auditar(tx, { entidade: 'veiculo', acao: 'IMPORTAR_PLANILHA', depois: resumo, usuario_id: eu.id });
        },
        { timeout: 60_000 },
      );
    }
    return { confirmado: true, resumo, linhas: semDados.filter((l) => l.status !== 'sem_mudanca') };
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
