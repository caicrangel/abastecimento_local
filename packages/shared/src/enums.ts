export const PERFIS = ['ADMIN', 'ABASTECEDOR', 'CONFERENTE'] as const;
export const ROTULO_PERFIL: Record<(typeof PERFIS)[number], string> = { ADMIN: 'Administrador', ABASTECEDOR: 'Abastecedor', CONFERENTE: 'Conferente' };
export type Perfil = (typeof PERFIS)[number];

export const TIPOS_VEICULO = ['ONIBUS', 'APOIO', 'MAQUINA'] as const;
export type TipoVeiculo = (typeof TIPOS_VEICULO)[number];
export const TIPO_LABEL: Record<TipoVeiculo, string> = {
  ONIBUS: 'Ônibus',
  APOIO: 'Apoio',
  MAQUINA: 'Máquina/equipamento',
};

export const SITUACOES = ['PENDENTE', 'ABASTECIDO', 'NAO_ABASTECIDO'] as const;
export type Situacao = (typeof SITUACOES)[number];
export const SITUACAO_LABEL: Record<Situacao, string> = {
  PENDENTE: 'Pendente',
  ABASTECIDO: 'Abastecido',
  NAO_ABASTECIDO: 'NÃO ABASTECIDO',
};

export const STATUS_MOVIMENTO = ['ABERTO', 'FECHADO'] as const;
export type StatusMovimento = (typeof STATUS_MOVIMENTO)[number];

export const FLAGS = {
  ROLETA_MENOR: 'ROLETA_MENOR',
  SALTO_ROLETA: 'SALTO_ROLETA',
  ROLETA_NAO_LIDA: 'ROLETA_NAO_LIDA',
  DIESEL_ALTO: 'DIESEL_ALTO',
  EDITADO: 'EDITADO',
} as const;
export type Flag = keyof typeof FLAGS;
export const FLAG_LABEL: Record<Flag, string> = {
  ROLETA_MENOR: 'Roleta menor que a anterior',
  SALTO_ROLETA: 'Salto grande na roleta',
  ROLETA_NAO_LIDA: 'Roleta não lida',
  DIESEL_ALTO: 'Diesel alto (≥ limite do tanque)',
  EDITADO: 'Lançamento corrigido',
};
