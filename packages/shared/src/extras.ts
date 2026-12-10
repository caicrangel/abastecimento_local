import { z } from 'zod';
import { parseDecimalBR, parseInteiro } from './numeros';

/**
 * Campos extras do lançamento: o admin cria em Configurações → Lançamento e eles aparecem na hora
 * no formulário do abastecedor (sem mexer no código). Os valores ficam em abastecimentos.extras,
 * por id do campo — o id não muda quando se renomeia o rótulo.
 */
export const TIPOS_CAMPO_EXTRA = ['inteiro', 'decimal', 'texto', 'sim_nao', 'opcoes'] as const;
export type TipoCampoExtra = (typeof TIPOS_CAMPO_EXTRA)[number];
export const TIPO_CAMPO_EXTRA_LABEL: Record<TipoCampoExtra, string> = {
  inteiro: 'Número inteiro',
  decimal: 'Número com vírgula',
  texto: 'Texto curto',
  sim_nao: 'Sim / Não',
  opcoes: 'Lista de opções',
};

export const campoExtraSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]{1,40}$/, 'Use letras minúsculas, números e _'),
    rotulo: z.string().trim().min(1, 'Informe o nome do campo').max(60),
    tipo: z.enum(TIPOS_CAMPO_EXTRA),
    obrigatorio: z.boolean(),
    ativo: z.boolean(),
    /** Tipos de veículo que pedem o campo (vazio = todos). */
    tipos_veiculo: z.array(z.enum(['ONIBUS', 'APOIO', 'MAQUINA'])).max(3),
    unidade: z.string().trim().max(12).optional().default(''),
    dica: z.string().trim().max(120).optional().default(''),
    /** Exemplo apagado dentro do campo vazio (placeholder). */
    exemplo: z.string().trim().max(30).optional().default(''),
    opcoes: z.array(z.string().trim().min(1).max(60)).max(20).optional().default([]),
    min: z.number().nullable().optional().default(null),
    max: z.number().nullable().optional().default(null),
    /** Dias da semana em que o campo é pedido (0 = domingo … 6 = sábado; vazio = todos os dias). Vale o dia do movimento. */
    dias_semana: z.array(z.number().int().min(0).max(6)).max(7).optional().default([]),
    /** Aviso mostrado ao abrir o lançamento do veículo nos dias em que o campo vale (vazio = sem aviso). */
    alerta: z.string().trim().max(300).optional().default(''),
  })
  .refine((c) => c.tipo !== 'opcoes' || c.opcoes.length >= 2, { message: 'A lista precisa de pelo menos 2 opções', path: ['opcoes'] });
export type CampoExtra = z.infer<typeof campoExtraSchema>;

export const camposExtrasSchema = z
  .array(campoExtraSchema)
  .max(20)
  .refine((l) => new Set(l.map((c) => c.id)).size === l.length, { message: 'Dois campos com o mesmo identificador' });

export type ValorExtra = number | string | boolean;
export type ValoresExtras = Record<string, ValorExtra>;

/** Gera um id estável a partir do rótulo (sem acento, minúsculo) que não colide com os existentes. */
export function idCampoExtra(rotulo: string, existentes: string[]) {
  const base =
    rotulo
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'campo';
  let id = base;
  for (let i = 2; existentes.includes(id); i++) id = `${base}_${i}`;
  return id;
}

export const DIAS_SEMANA_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;
export const DIAS_SEMANA_NOME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const;

/** Dia da semana (0 = domingo) de uma data AAAA-MM-DD (a data do movimento, não a hora do relógio). */
export function diaDaSemana(dataIso: string): number {
  return new Date(`${dataIso.slice(0, 10)}T12:00:00Z`).getUTCDay();
}

/** "todos os dias", "sábado", "seg, qua e sex". */
export function textoDias(dias: number[] | undefined): string {
  if (!dias?.length || dias.length === 7) return 'todos os dias';
  const n = [...dias].sort((a, b) => a - b);
  if (n.length === 1) return DIAS_SEMANA_NOME[n[0]];
  const c = n.map((d) => DIAS_SEMANA_CURTO[d].toLowerCase());
  return `${c.slice(0, -1).join(', ')} e ${c[c.length - 1]}`;
}

/**
 * Campos que valem para o veículo (ativos e do tipo dele). Com `diaSemana`, só os pedidos naquele dia
 * (o dia do movimento); sem ele, ignora os dias (ex.: exibir valores já gravados).
 */
export function camposDoVeiculo(campos: CampoExtra[], tipoVeiculo: string, diaSemana?: number) {
  return campos.filter(
    (c) =>
      c.ativo &&
      (!c.tipos_veiculo.length || c.tipos_veiculo.includes(tipoVeiculo as never)) &&
      (diaSemana === undefined || !c.dias_semana?.length || c.dias_semana.includes(diaSemana)),
  );
}

const vazio = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/**
 * Valida e normaliza os valores enviados (texto do formulário ou JSON).
 * Devolve só os campos conhecidos que valem para o veículo; `erros` por id do campo.
 */
export function validarExtras(campos: CampoExtra[], tipoVeiculo: string, entrada: Record<string, unknown> | null | undefined, diaSemana?: number) {
  const valores: ValoresExtras = {};
  const erros: Record<string, string> = {};
  const e = entrada ?? {};
  for (const c of camposDoVeiculo(campos, tipoVeiculo, diaSemana)) {
    const bruto = e[c.id];
    if (vazio(bruto)) {
      if (c.obrigatorio) erros[c.id] = `Informe ${c.rotulo}.`;
      continue;
    }
    switch (c.tipo) {
      case 'inteiro':
      case 'decimal': {
        const n = c.tipo === 'inteiro' ? parseInteiro(bruto) : parseDecimalBR(bruto);
        if (n === null || Number.isNaN(n)) erros[c.id] = `${c.rotulo}: número inválido.`;
        else if (c.min !== null && n < c.min) erros[c.id] = `${c.rotulo}: mínimo ${c.min}.`;
        else if (c.max !== null && n > c.max) erros[c.id] = `${c.rotulo}: máximo ${c.max}.`;
        else valores[c.id] = n;
        break;
      }
      case 'sim_nao': {
        const s = String(bruto).trim().toLowerCase();
        if (bruto === true || ['true', 'sim', 's', '1'].includes(s)) valores[c.id] = true;
        else if (bruto === false || ['false', 'nao', 'não', 'n', '0'].includes(s)) valores[c.id] = false;
        else erros[c.id] = `${c.rotulo}: responda Sim ou Não.`;
        break;
      }
      case 'opcoes': {
        const s = String(bruto).trim();
        if (!c.opcoes.includes(s)) erros[c.id] = `${c.rotulo}: escolha uma das opções.`;
        else valores[c.id] = s;
        break;
      }
      default: {
        const s = String(bruto).trim();
        if (s.length > 200) erros[c.id] = `${c.rotulo}: até 200 caracteres.`;
        else valores[c.id] = s;
      }
    }
  }
  return { valores, erros };
}

/** Texto para exibir um valor (relatórios, detalhe). */
export function formatarExtra(c: Pick<CampoExtra, 'tipo' | 'unidade'> | undefined, v: ValorExtra | undefined | null): string {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  if (typeof v === 'number') {
    const t = c?.tipo === 'decimal' ? v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : v.toLocaleString('pt-BR');
    return c?.unidade ? `${t} ${c.unidade}` : t;
  }
  return String(v);
}
