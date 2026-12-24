import type { ConfigPublica, Situacao, TipoVeiculo } from '@cbh/shared';

export interface Usuario {
  id: string;
  nome: string;
  login: string;
  perfil: 'ADMIN' | 'ABASTECEDOR' | 'CONFERENTE';
  trocar_senha: boolean;
}

export type ConfigApp = ConfigPublica & { motivos: { id: string; descricao: string }[] };

export interface ItemQuadro {
  veiculo_id: string;
  numero_ordem: string;
  rotulo: string;
  rotulo_completo: boolean;
  tipo: TipoVeiculo;
  situacao: Situacao;
  na_lista: boolean;
  diario_obrigatorio: boolean;
  modelo?: string | null;
  placa?: string | null;
  tanque_diesel_l?: number | null;
  tanque_arla_l?: number | null;
  usa_roleta?: boolean;
  usa_arla?: boolean;
  hora?: string | null;
  abastecimento_id?: string | null;
  abastecedor?: string | null;
  abastecedor_id?: string | null;
  diesel_l?: number | null;
  arla_l?: number | null;
  flags?: string[];
  motivo?: string | null;
  observacao?: string | null;
  ciencia_por?: string | null;
  ciencia_por_nome?: string | null;
  ciencia_em?: string | null;
  ciencia_texto?: string | null;
  lote_id?: string | null;
  roleta?: number | null;
  roleta_nao_lida_motivo?: string | null;
  passageiros?: number | null;
  ultima_roleta?: number | null;
  ultima_roleta_data?: string | null;
  /** Campos obrigatórios deixados para concluir depois (veículo laranja). */
  a_concluir?: string[];
  /** rodízio: campos que o veículo ainda deve neste movimento */
  rodizio?: RodizioVeiculo | null;
}

export interface RodizioVeiculo {
  devidos: Record<string, 'dia' | 'atrasado'>;
  slots: Record<string, number>;
  /** quadro: já abastecido, falta voltar e marcar "Sim" nestes campos */
  aguardando?: string[];
}

export interface ResumoQuadro {
  total: number;
  /** Lançamentos com campos para concluir (laranja). */
  a_concluir?: number;
  abastecidos: number;
  nao_abastecidos: number;
  pendentes: number;
  meus: number;
  fora_da_lista: number;
  diarios_pendentes: string[];
}

export interface ResumoMovimento {
  id: string;
  data_referencia: string;
  status: 'ABERTO' | 'FECHADO';
  aberto_em: string;
  aberto_por_nome: string;
  fechado_em: string | null;
  fechado_por_nome: string | null;
  fechado_automaticamente: boolean;
  abastecidos: number;
  nao_abastecidos: number;
  pendentes: number;
  total: number;
  /** aberto há mais de 24 h (só aviso) */
  atrasado?: boolean;
}

export interface EstadoAtual {
  agora: string;
  data_referencia_atual: string;
  movimento: ResumoMovimento | null;
  pode_abrir: boolean;
  pode_reabrir?: boolean;
  /** aberto por engano: quem iniciou cancela enquanto nenhum veículo foi preenchido */
  pode_cancelar?: boolean;
  /** O movimento de hoje já foi feito (fechado): o próximo só no dia seguinte, ou reabrindo este. */
  hoje_feito?: { id: string; fechado_por_nome: string | null; fechado_em: string | null } | null;
  /** Movimento aberto: o abastecedor corrige os próprios registros sem limite de minutos. */
  corrige_no_plantao?: boolean;
  ultimo: ResumoMovimento | null;
  quadro: { itens: ItemQuadro[]; resumo: ResumoQuadro } | null;
}

export interface VeiculoPendente {
  veiculo_id: string;
  numero_ordem: string;
  tipo: TipoVeiculo;
  modelo: string | null;
  placa: string | null;
  tanque_diesel_l: number;
  tanque_arla_l: number | null;
  usa_roleta: boolean;
  usa_arla: boolean;
  diario_obrigatorio: boolean;
  na_lista: boolean;
  situacao: Situacao;
  roleta_movimento: number | null;
  roleta_nao_lida_motivo: string | null;
  ultima_roleta: number | null;
  ultima_roleta_data: string | null;
  ultimo_abastecimento: string | null;
  /** rodízio: campos pedidos hoje para o veículo (dia dele ou atrasado) e o dia de cada um */
  rodizio?: RodizioVeiculo | null;
}

export interface Abastecimento {
  id: string;
  movimento_id: string;
  data_referencia: string;
  movimento_status: string;
  veiculo_id: string;
  numero_ordem: string;
  tipo: TipoVeiculo;
  modelo: string | null;
  tanque_diesel_l: number;
  tanque_arla_l: number | null;
  usa_roleta: boolean;
  usa_arla: boolean;
  usuario_id: string;
  abastecedor: string;
  arla_l: number | null;
  diesel_l: number | null;
  /** Combustível pedido para o veículo (ou já gravado). */
  usa_diesel?: boolean;
  odometro_km: number | null;
  extras?: Record<string, number | string | boolean>;
  tem_foto: boolean;
  registrado_em: string;
  flags: string[];
  justificativa: string | null;
  roleta: number | null;
  roleta_anterior: number | null;
  passageiros: number | null;
  movimentos_acumulados: number | null;
  roleta_nao_lida_motivo: string | null;
  a_concluir?: string[];
  rodizio?: RodizioVeiculo | null;
  /** campos extras com foto disponível */
  fotos_extras?: string[];
  historico?: { acao: string; em: string; antes: Record<string, unknown> | null; depois: Record<string, unknown> | null; justificativa: string | null; usuario: string | null }[];
}

export interface Veiculo {
  id: string;
  numero_ordem: string;
  placa: string | null;
  tipo: TipoVeiculo;
  modelo: string | null;
  tanque_diesel_l: number;
  tanque_arla_l: number | null;
  usa_roleta: boolean;
  usa_arla: boolean;
  abastecimento_diario_obrigatorio: boolean;
  controla_pendencia: boolean;
  ativo: boolean;
  observacao: string | null;
  ultimo_abastecimento?: string | null;
  dias_sem_abastecer?: number | null;
  situacao_at?: 'ok' | 'atencao' | 'critico';
}

/** Item da aba Movimentos (fechados). */
export interface MovimentoFechado extends ResumoMovimento {
  /** o usuário iniciou ou fechou este movimento */
  meu: boolean;
  pode_reabrir: boolean;
}
