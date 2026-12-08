import { z } from 'zod';
import { camposExtrasSchema } from './extras';
import { mesclarCamposSistema, CAMPOS_SISTEMA_PADRAO, camposSistemaSchema, ORDEM_CAMPOS_PADRAO, ordemCamposSchema } from './campos';

const cor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use #RRGGBB');

export const coluna_planilha = z.object({ campo: z.string(), titulo: z.string().min(1).max(80) });

export const tipoPadraoSchema = z.object({
  usa_roleta: z.boolean(),
  usa_arla: z.boolean(),
  controla_pendencia: z.boolean(),
});

/** Aparência / layout — tudo que muda a cara do app, editável na aba Configurações. */
export const aparenciaSchema = z.object({
  nome_app: z.string().min(1).max(40),
  empresa: z.string().max(60),
  /** Logo enviada em Configurações (id da imagem, '' = ícone padrão). Servida em /api/configuracoes/logo/:id. */
  logo: z.string().regex(/^([a-f0-9]{16})?$/),
  /** No computador o menu lateral começa recolhido (só ícones); cada aparelho pode mudar. */
  menu_recolhido: z.boolean(),
  tema: z.enum(['auto', 'claro', 'escuro']),
  cor_destaque: cor,
  cor_abastecido: cor,
  cor_nao_abastecido: cor,
  escala_fonte: z.enum(['normal', 'grande', 'muito_grande']),
  densidade: z.enum(['confortavel', 'compacta']),
  cantos: z.enum(['retos', 'suaves', 'arredondados']),
  quadro_colunas_celular: z.number().int().min(6).max(12),
  quadro_tamanho_celula: z.enum(['pequena', 'normal', 'grande']),
  quadro_rotulo: z.enum(['sufixo', 'completo']),
  quadro_digitos_rotulo: z.number().int().min(2).max(6),
  quadro_mostrar_ponto_diario: z.boolean(),
  mostrar_maquinas_no_quadro: z.boolean(),
  animacoes: z.boolean(),
  vibracao: z.boolean(),
  toast_segundos: z.number().int().min(2).max(10),
  painel_admin_blocos: z.array(
    z.enum(['quadro', 'progresso', 'indicadores', 'alertas', 'por_hora', 'por_abastecedor', 'ultimos']),
  ),
});
export type Aparencia = z.infer<typeof aparenciaSchema>;

export const configSchema = z.object({
  // ---- Movimento (sem horário: abre quem chega, fecha quando a frota toda estiver conferida)
  /** abastecedor pode reabrir o último movimento fechado enquanto o próximo não foi aberto */
  abastecedor_reabre_no_plantao: z.boolean(),
  /** Com o movimento aberto, o abastecedor corrige os próprios lançamentos sem limite de tempo. */
  abastecedor_corrige_no_plantao: z.boolean(),
  // ---- Limites
  janela_correcao_min: z.number().int().min(0).max(240),
  roleta_salto_max: z.number().int().min(1).max(1_000_000),
  diesel_alto_pct: z.number().min(50).max(100),
  at_dias_atencao: z.number().int().min(1).max(365),
  at_dias_critico: z.number().int().min(1).max(365),
  movimentos_sem_abastecer_alerta: z.number().int().min(1).max(30),
  diario_obrigatorio_tanque_min: z.number().min(0).max(5000),
  // ---- Lançamento
  atalhos_arla: z.array(z.number().min(0).max(500)).max(8),
  /** Campos do sistema (roleta, foto, ARLA, diesel, km): nome, ajuda, ligado, obrigatório e tipos de veículo. */
  campos_sistema: camposSistemaSchema,
  /** Ordem dos campos no formulário: "sis:roleta"… para os do sistema, o id para os criados. */
  ordem_campos: ordemCamposSchema,
  confirmar_antes_de_salvar: z.boolean(),
  fila_offline: z.boolean(),
  intervalo_atualizacao_s: z.number().int().min(3).max(120),
  motivos_roleta_nao_lida: z.array(z.string().min(1).max(80)).min(1).max(20),
  /** Campos que o admin cria para o abastecedor informar no lançamento. */
  campos_extras: camposExtrasSchema,
  // ---- Tipos de veículo (padrões ao cadastrar)
  tipos_padrao: z.object({ ONIBUS: tipoPadraoSchema, APOIO: tipoPadraoSchema, MAQUINA: tipoPadraoSchema }),
  // ---- Fotos
  retencao_fotos_dias: z.number().int().min(7).max(3650),
  foto_lado_max_px: z.number().int().min(640).max(4000),
  foto_qualidade: z.number().min(0.3).max(0.95),
  // ---- Relatórios
  r2_layout_planilha: z.array(coluna_planilha).min(1),
  // ---- Aparência
  aparencia: aparenciaSchema,
});
export type Config = z.infer<typeof configSchema>;
export const configParcialSchema = configSchema.partial().extend({
  aparencia: aparenciaSchema.partial().optional(),
});

/** Colunas disponíveis no R2 (Lançamentos detalhados). */
export const COLUNAS_R2: { campo: string; titulo: string }[] = [
  { campo: 'data_referencia', titulo: 'Data ref.' },
  { campo: 'hora', titulo: 'Hora' },
  { campo: 'numero_ordem', titulo: 'Nº ordem' },
  { campo: 'tipo', titulo: 'Tipo' },
  { campo: 'roleta', titulo: 'Roleta' },
  { campo: 'roleta_anterior', titulo: 'Roleta anterior' },
  { campo: 'passageiros', titulo: 'Passageiros' },
  { campo: 'movimentos_acumulados', titulo: 'Movimentos acumulados' },
  { campo: 'arla_l', titulo: 'ARLA (L)' },
  { campo: 'diesel_l', titulo: 'Diesel (L)' },
  { campo: 'abastecedor', titulo: 'Abastecedor' },
  { campo: 'flags', titulo: 'Flags' },
  { campo: 'foto', titulo: 'Link da foto' },
  { campo: 'placa', titulo: 'Placa' },
  { campo: 'modelo', titulo: 'Modelo' },
  { campo: 'odometro_km', titulo: 'Odômetro (km)' },
  { campo: 'data_hora', titulo: 'Carimbo de data/hora' },
];

export const CONFIG_PADRAO: Config = {
  abastecedor_reabre_no_plantao: true,
  abastecedor_corrige_no_plantao: true,
  janela_correcao_min: 10,
  roleta_salto_max: 3000,
  diesel_alto_pct: 95,
  at_dias_atencao: 25,
  at_dias_critico: 30,
  movimentos_sem_abastecer_alerta: 2,
  diario_obrigatorio_tanque_min: 600,
  atalhos_arla: [0, 10, 20, 30],
  campos_sistema: CAMPOS_SISTEMA_PADRAO,
  ordem_campos: ORDEM_CAMPOS_PADRAO,
  confirmar_antes_de_salvar: true,
  fila_offline: true,
  intervalo_atualizacao_s: 10,
  motivos_roleta_nao_lida: ['Veículo fora da garagem', 'Visor da roleta apagado ou com defeito', 'Outro'],
  campos_extras: [],
  tipos_padrao: {
    ONIBUS: { usa_roleta: true, usa_arla: true, controla_pendencia: true },
    APOIO: { usa_roleta: false, usa_arla: false, controla_pendencia: true },
    MAQUINA: { usa_roleta: false, usa_arla: false, controla_pendencia: false },
  },
  retencao_fotos_dias: 365,
  foto_lado_max_px: 1600,
  foto_qualidade: 0.7,
  r2_layout_planilha: COLUNAS_R2.slice(0, 13),
  aparencia: {
    nome_app: 'CBH Abastecimento',
    empresa: 'Cidade BH Transportes',
    logo: '',
    menu_recolhido: false,
    tema: 'auto',
    cor_destaque: '#F5B400',
    cor_abastecido: '#1FA855',
    cor_nao_abastecido: '#E5383B',
    escala_fonte: 'normal',
    densidade: 'confortavel',
    cantos: 'suaves',
    quadro_colunas_celular: 9,
    quadro_tamanho_celula: 'normal',
    quadro_rotulo: 'sufixo',
    quadro_digitos_rotulo: 3,
    quadro_mostrar_ponto_diario: true,
    mostrar_maquinas_no_quadro: false,
    animacoes: true,
    vibracao: true,
    toast_segundos: 3,
    painel_admin_blocos: ['quadro', 'progresso', 'indicadores', 'alertas', 'por_hora', 'por_abastecedor', 'ultimos'],
  },
};

/** Configuração mesclada: padrão ← (opcional) parcial salva. */
export function mesclarConfig(base: Config, parcial: Partial<Config> & { aparencia?: Partial<Config['aparencia']> }): Config {
  return {
    ...base,
    ...parcial,
    aparencia: { ...base.aparencia, ...(parcial.aparencia ?? {}) },
    tipos_padrao: { ...base.tipos_padrao, ...(parcial.tipos_padrao ?? {}) },
    campos_sistema: mesclarCamposSistema(base.campos_sistema, parcial.campos_sistema),
  } as Config;
}

/** Subconjunto que qualquer usuário logado recebe (o front precisa para funcionar). */
export type ConfigPublica = Pick<
  Config,
  | 'abastecedor_reabre_no_plantao'
  | 'abastecedor_corrige_no_plantao'
  | 'janela_correcao_min'
  | 'roleta_salto_max'
  | 'diesel_alto_pct'
  | 'atalhos_arla'
  | 'campos_sistema'
  | 'ordem_campos'
  | 'confirmar_antes_de_salvar'
  | 'fila_offline'
  | 'intervalo_atualizacao_s'
  | 'motivos_roleta_nao_lida'
  | 'campos_extras'
  | 'foto_lado_max_px'
  | 'foto_qualidade'
  | 'aparencia'
>;

export function configPublica(c: Config): ConfigPublica {
  const {
    abastecedor_reabre_no_plantao, abastecedor_corrige_no_plantao, janela_correcao_min, roleta_salto_max, diesel_alto_pct,
    atalhos_arla, campos_sistema, ordem_campos, confirmar_antes_de_salvar, fila_offline, intervalo_atualizacao_s,
    motivos_roleta_nao_lida, campos_extras, foto_lado_max_px, foto_qualidade, aparencia,
  } = c;
  return {
    abastecedor_reabre_no_plantao, abastecedor_corrige_no_plantao, janela_correcao_min, roleta_salto_max, diesel_alto_pct,
    atalhos_arla, campos_sistema, ordem_campos, confirmar_antes_de_salvar, fila_offline, intervalo_atualizacao_s,
    motivos_roleta_nao_lida, campos_extras, foto_lado_max_px, foto_qualidade, aparencia,
  };
}
