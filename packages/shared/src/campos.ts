import { z } from 'zod';
import { TIPOS_VEICULO } from './enums';
import { camposDoVeiculo, type CampoExtra } from './extras';

/**
 * Campos do lançamento: os do sistema (alimentam cálculos e relatórios) e os criados pelo admin
 * (campos_extras) formam uma lista só, na ordem de `ordem_campos`. Os do sistema podem ser renomeados,
 * reordenados, restritos a tipos de veículo, opcionais e desligados; o tipo de dado deles não muda.
 */
export const CAMPOS_SISTEMA = ['roleta', 'foto', 'arla', 'diesel', 'km'] as const;
export type CampoSistemaId = (typeof CAMPOS_SISTEMA)[number];

export const campoSistemaSchema = z.object({
  rotulo: z.string().trim().min(1, 'Informe o nome do campo').max(40),
  dica: z.string().trim().max(120).optional().default(''),
  /** Exemplo que aparece apagado dentro do campo vazio (placeholder). */
  exemplo: z.string().trim().max(30).optional().default(''),
  ativo: z.boolean(),
  obrigatorio: z.boolean(),
  /**
   * Obrigatório, mas pode ficar em branco na hora e ser completado depois (ex.: diesel/ARLA anotados no fim do
   * abastecimento). O veículo fica laranja ("falta concluir") e o movimento não fecha até completar.
   */
  concluir_depois: z.boolean().optional().default(false),
  /** Tipos de veículo que pedem o campo (vazio = todos). Roleta e ARLA ainda dependem do cadastro do veículo. */
  tipos_veiculo: z.array(z.enum(TIPOS_VEICULO)).max(3),
  /** Dias da semana em que o campo é pedido (0 = domingo … 6 = sábado; vazio = todos). Vale o dia do movimento. */
  dias_semana: z.array(z.number().int().min(0).max(6)).max(7).optional().default([]),
  /** Aviso mostrado ao abrir o lançamento nos dias em que o campo vale (vazio = sem aviso). */
  alerta: z.string().trim().max(300).optional().default(''),
  /** Pede também uma foto como contraprova do valor digitado (não vale para o campo Foto, que já é foto). */
  exigir_foto: z.boolean().optional().default(false),
});
export type CampoSistema = z.infer<typeof campoSistemaSchema>;

export const camposSistemaSchema = z.object({
  roleta: campoSistemaSchema,
  foto: campoSistemaSchema,
  arla: campoSistemaSchema,
  diesel: campoSistemaSchema,
  km: campoSistemaSchema,
});
export type CamposSistema = z.infer<typeof camposSistemaSchema>;

/** Prefixo dos campos do sistema em `ordem_campos` (os criados usam o próprio id). */
export const SIS = 'sis:';
export const ordemCamposSchema = z.array(z.string().min(1).max(60)).max(40);

/** O que cada campo do sistema alimenta (aparece na tela de configuração). */
export const CAMPO_SISTEMA_INFO: Record<CampoSistemaId, { tipo: string; alimenta: string; desligar: string; opcional: string }> = {
  roleta: {
    tipo: 'Número inteiro',
    alimenta: 'Passageiros (Δ roleta), relatório SBE, alerta de salto e fechamento',
    desligar: 'Some do lançamento, do “não abastecido” e do fechamento. Passageiros e o relatório SBE ficam sem dados novos.',
    opcional: 'Pode ficar em branco; o fechamento não cobra a leitura.',
  },
  foto: { tipo: 'Foto', alimenta: 'Comprovação do lançamento (link da foto nos relatórios)', desligar: 'O lançamento deixa de pedir foto.', opcional: '' },
  arla: { tipo: 'Litros', alimenta: 'Totais de ARLA e % do diesel', desligar: 'Os totais de ARLA ficam sem dados novos.', opcional: '' },
  diesel: {
    tipo: 'Litros',
    alimenta: 'Combustível: totais, médias e alerta de tanque cheio',
    desligar: 'O lançamento deixa de pedir combustível; totais, médias e o alerta de tanque cheio ficam sem dados novos.',
    opcional: 'Lançamentos sem combustível ficam fora dos totais e das médias.',
  },
  km: { tipo: 'Número inteiro', alimenta: 'Odômetro gravado no lançamento', desligar: 'O lançamento deixa de pedir o km.', opcional: '' },
};

export const CAMPOS_SISTEMA_PADRAO: CamposSistema = {
  roleta: { concluir_depois: false, dias_semana: [], alerta: '', exigir_foto: false, rotulo: 'Roleta', dica: '', exemplo: '000000', ativo: true, obrigatorio: true, tipos_veiculo: [] },
  foto: { concluir_depois: false, dias_semana: [], alerta: '', exigir_foto: false, rotulo: 'Foto do odômetro', dica: '', exemplo: '', ativo: true, obrigatorio: true, tipos_veiculo: [] },
  arla: { concluir_depois: false, dias_semana: [], alerta: '', exigir_foto: false, rotulo: 'ARLA (L)', dica: '', exemplo: '0', ativo: true, obrigatorio: true, tipos_veiculo: [] },
  diesel: { concluir_depois: false, dias_semana: [], alerta: '', exigir_foto: false, rotulo: 'Diesel (L)', dica: '', exemplo: '0,0', ativo: true, obrigatorio: true, tipos_veiculo: [] },
  km: { concluir_depois: false, dias_semana: [], alerta: '', exigir_foto: false, rotulo: 'Odômetro (km)', dica: '', exemplo: '000000', ativo: false, obrigatorio: false, tipos_veiculo: [] },
};
export const ORDEM_CAMPOS_PADRAO = CAMPOS_SISTEMA.map((c) => SIS + c);

/** Junta campo a campo: o que foi salvo antes de existir uma propriedade nova recebe o padrão dela. */
export function mesclarCamposSistema(base: CamposSistema, parcial?: Partial<Record<CampoSistemaId, Partial<CampoSistema>>>): CamposSistema {
  const out = { ...base };
  for (const id of CAMPOS_SISTEMA) if (parcial?.[id]) out[id] = { ...base[id], ...parcial[id] } as CampoSistema;
  return normalizarCamposSistema(out);
}

/** Nada é travado: todos os campos (inclusive roleta e diesel) podem ser ligados, desligados e opcionais. */
export function normalizarCamposSistema(c: CamposSistema): CamposSistema {
  return c;
}

/** Ordem completa: a salva, sem ids desconhecidos, com os que faltarem no fim (campos novos entram por último). */
export function ordemEfetiva(ordem: string[], extras: Pick<CampoExtra, 'id'>[]): string[] {
  const validos = new Set([...ORDEM_CAMPOS_PADRAO, ...extras.map((e) => e.id)]);
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const id of ordem) if (validos.has(id) && !vistos.has(id)) { vistos.add(id); out.push(id); }
  for (const id of [...ORDEM_CAMPOS_PADRAO, ...extras.map((e) => e.id)]) if (!vistos.has(id)) { vistos.add(id); out.push(id); }
  return out;
}

interface VeiculoCampos { tipo: string; usa_roleta: boolean; usa_arla: boolean }
interface CfgCampos { campos_sistema: CamposSistema }

/** O campo do sistema é pedido para este veículo? (campo ligado + tipo do veículo + cadastro do veículo para roleta/ARLA). */
export function pedeCampo(cfg: CfgCampos, id: CampoSistemaId, v: VeiculoCampos): boolean {
  const c = cfg.campos_sistema[id];
  if (!c.ativo) return false;
  if (c.tipos_veiculo.length && !c.tipos_veiculo.includes(v.tipo as never)) return false;
  if (id === 'roleta') return v.usa_roleta;
  if (id === 'arla') return v.usa_arla;
  return true;
}

/** Campo pedido e obrigatório para o veículo. */
export function exigeCampo(cfg: CfgCampos, id: CampoSistemaId, v: VeiculoCampos): boolean {
  return pedeCampo(cfg, id, v) && cfg.campos_sistema[id].obrigatorio;
}

/** Obrigatório que pode ficar em branco no lançamento e ser concluído depois. */
export function concluiDepois(cfg: CfgCampos, id: CampoSistemaId, v: VeiculoCampos): boolean {
  return exigeCampo(cfg, id, v) && !!cfg.campos_sistema[id].concluir_depois;
}

/** Chave da foto de contraprova de um campo do sistema (em fotos_extras, ao lado das dos campos criados). */
export const chaveFotoSistema = (id: CampoSistemaId) => `sis_${id}`;

/** O campo do sistema pede foto de contraprova para este veículo ("Exigir foto" ligado e campo pedido). */
export function pedeFotoSistema(cfg: CfgCampos, id: CampoSistemaId, v: VeiculoCampos): boolean {
  return id !== 'foto' && !!cfg.campos_sistema[id].exigir_foto && pedeCampo(cfg, id, v);
}

/** Campos do sistema que pedem foto de contraprova para o veículo. */
export function camposSistemaComFoto(cfg: CfgCampos, v: VeiculoCampos): CampoSistemaId[] {
  return CAMPOS_SISTEMA.filter((id) => pedeFotoSistema(cfg, id, v));
}

export interface ValoresSistema {
  roleta?: number | null;
  arla_l?: number | null;
  diesel_l?: number | null;
  odometro_km?: number | null;
}

/**
 * Fotos de contraprova dos campos do sistema: cobradas quando o valor foi informado
 * (roleta "não consegui ler" ou campo deixado para concluir depois não pedem foto agora).
 * Erros por "foto_<id do campo>".
 */
export function validarFotosSistema(cfg: CfgCampos, v: VeiculoCampos, d: ValoresSistema, temFoto: (chave: string) => boolean, so?: CampoSistemaId[]): Record<string, string> {
  const valor: Record<CampoSistemaId, number | null | undefined> = { roleta: d.roleta, foto: null, arla: d.arla_l, diesel: d.diesel_l, km: d.odometro_km };
  const erros: Record<string, string> = {};
  for (const id of camposSistemaComFoto(cfg, v)) {
    if (so && !so.includes(id)) continue;
    const x = valor[id];
    if (x === null || x === undefined || Number.isNaN(x) || temFoto(chaveFotoSistema(id))) continue;
    erros[`foto_${id}`] = `${cfg.campos_sistema[id].rotulo}: tire a foto para comprovar.`;
  }
  return erros;
}

/** Complemento do nome do campo no formulário de lançamento. */
export function sufixoCampo(c: Pick<CampoSistema, 'obrigatorio' | 'concluir_depois'>): string {
  if (!c.obrigatorio) return ' (opcional)';
  return c.concluir_depois ? ' (pode concluir depois)' : '';
}

/** Campos como valem na hora de lançar: os "pode concluir depois" aceitam ficar em branco. */
export function camposParaLancar(cs: CamposSistema): CamposSistema {
  const out = { ...cs };
  for (const id of CAMPOS_SISTEMA) if (cs[id].obrigatorio && cs[id].concluir_depois) out[id] = { ...cs[id], obrigatorio: false };
  return out;
}

export interface DadosGravados {
  diesel_l: number | null;
  arla_l: number | null;
  odometro_km: number | null;
  roleta: number | null;
  roleta_nao_lida_motivo: string | null;
  /** Lançado sem foto (não conta foto removida pela retenção). */
  sem_foto: boolean;
}

/**
 * Campos "pode concluir depois" que ficaram em branco: o veículo fica laranja até alguém concluir.
 * Só esses contam: mudar outro campo para obrigatório não pinta de laranja os lançamentos já feitos.
 */
export function camposAConcluir(cfg: CfgCampos, v: VeiculoCampos, d: DadosGravados): CampoSistemaId[] {
  const vazio: Record<CampoSistemaId, boolean> = {
    roleta: d.roleta === null && !d.roleta_nao_lida_motivo,
    foto: d.sem_foto,
    arla: d.arla_l === null,
    diesel: d.diesel_l === null,
    km: d.odometro_km === null,
  };
  return CAMPOS_SISTEMA.filter((id) => vazio[id] && concluiDepois(cfg, id, v));
}

/** O campo vale no dia (vazio = todos os dias). */
export function valeNoDia(c: { dias_semana?: number[]; frequencia?: string }, diaSemana: number): boolean {
  // rodízio: o dia é de cada veículo (aplicarRodizio decide)
  if (c.frequencia === 'rodizio') return true;
  return !c.dias_semana?.length || c.dias_semana.includes(diaSemana);
}

/**
 * Configuração como vale no dia do movimento: campos (do sistema e criados) marcados para outros dias
 * da semana ficam desligados. Use em tudo que é de um movimento (lançar, quadro, fechamento, correção).
 */
export function configDoDia<T extends { campos_sistema: CamposSistema; campos_extras?: CampoExtra[] }>(cfg: T, diaSemana: number): T {
  const cs = { ...cfg.campos_sistema };
  for (const id of CAMPOS_SISTEMA) if (!valeNoDia(cs[id], diaSemana)) cs[id] = { ...cs[id], ativo: false };
  const extras = cfg.campos_extras?.map((c) => (valeNoDia(c, diaSemana) ? c : { ...c, ativo: false }));
  return { ...cfg, campos_sistema: cs, ...(extras ? { campos_extras: extras } : {}) };
}

/** Avisos ao abrir o lançamento do veículo no dia (campos do sistema e criados que têm alerta e valem hoje). */
export function alertasDoLancamento(cfg: { campos_sistema: CamposSistema; campos_extras: CampoExtra[]; ordem_campos?: string[] }, v: VeiculoCampos, diaSemana: number) {
  const doDia = configDoDia(cfg, diaSemana);
  const sis = CAMPOS_SISTEMA.filter((id) => doDia.campos_sistema[id].alerta?.trim() && pedeCampo(doDia, id, v)).map((id) => ({
    id: SIS + id,
    rotulo: doDia.campos_sistema[id].rotulo,
    texto: doDia.campos_sistema[id].alerta.trim(),
  }));
  const ext = camposDoVeiculo(doDia.campos_extras, v.tipo, diaSemana)
    .filter((c) => c.alerta?.trim())
    .map((c) => ({ id: c.id, rotulo: c.rotulo, texto: c.alerta.trim() }));
  const todos = [...sis, ...ext];
  const ordem = ordemEfetiva(cfg.ordem_campos ?? [], cfg.campos_extras);
  return todos.sort((a, b) => ordem.indexOf(a.id) - ordem.indexOf(b.id));
}

/** Veículo com usa_roleta / usa_arla já considerando a configuração dos campos (o que o app de fato pede). */
export function comCamposEfetivos<T extends VeiculoCampos>(cfg: CfgCampos, v: T): T {
  return { ...v, usa_roleta: pedeCampo(cfg, 'roleta', v), usa_arla: pedeCampo(cfg, 'arla', v) };
}

/**
 * Converte configurações antigas (exigir_foto, pedir_km) para os campos do sistema,
 * para quem já tinha o app configurado não perder o que escolheu.
 */
export function migrarCamposAntigos(salvo: Record<string, unknown>): Record<string, unknown> {
  if (salvo.campos_sistema !== undefined) return salvo;
  if (salvo.exigir_foto === undefined && salvo.pedir_km === undefined) return salvo;
  const cs: CamposSistema = JSON.parse(JSON.stringify(CAMPOS_SISTEMA_PADRAO));
  if (typeof salvo.exigir_foto === 'boolean') cs.foto.obrigatorio = salvo.exigir_foto;
  if (typeof salvo.pedir_km === 'boolean') cs.km.ativo = salvo.pedir_km;
  return { ...salvo, campos_sistema: cs };
}
