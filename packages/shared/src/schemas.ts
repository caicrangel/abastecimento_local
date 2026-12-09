import { z } from 'zod';
import { PERFIS, TIPOS_VEICULO } from './enums';
import { parseDecimalBR, parseInteiro } from './numeros';

/** Aceita número ou texto pt-BR ("12,5"). */
export const decimalBR = z.preprocess((v) => (v === '' || v === undefined ? null : parseDecimalBR(v) ?? Number.NaN), z.number().nullable());
export const inteiroBR = z.preprocess((v) => (v === '' || v === undefined ? null : parseInteiro(v) ?? Number.NaN), z.number().int().nullable());
const boolForm = z.preprocess((v) => v === true || v === 'true' || v === '1' || v === 'on', z.boolean());

export const loginSchema = z.object({
  login: z.string().trim().min(1, 'Informe o usuário').max(60).transform((s) => s.toLowerCase()),
  senha: z.string().min(1, 'Informe a senha').max(200),
});

export const senhaSchema = z.string().min(6, 'A senha precisa de pelo menos 6 caracteres').max(200);

export const trocarSenhaSchema = z.object({
  senha_atual: z.string().min(1).max(200),
  nova_senha: senhaSchema,
});

export const loginUsuario = z
  .string()
  .trim()
  .min(2, 'Login muito curto')
  .max(40)
  .regex(/^[a-zA-Z0-9._-]+$/, 'Use letras, números, ponto, hífen ou sublinhado')
  .transform((s) => s.toLowerCase());

export const usuarioCriarSchema = z.object({
  nome: z.string().trim().min(2, 'Informe o nome').max(80),
  login: loginUsuario,
  senha: senhaSchema,
  perfil: z.enum(PERFIS),
});

export const usuarioEditarSchema = z.object({
  nome: z.string().trim().min(2).max(80).optional(),
  login: loginUsuario.optional(),
  perfil: z.enum(PERFIS).optional(),
  ativo: z.boolean().optional(),
});

export const veiculoSchema = z.object({
  numero_ordem: z.string().trim().min(1, 'Informe o nº de ordem').max(20).regex(/^[0-9A-Za-z-]+$/, 'Nº de ordem inválido'),
  placa: z.string().trim().max(10).nullish().transform((s) => (s ? s.toUpperCase() : null)),
  tipo: z.enum(TIPOS_VEICULO),
  modelo: z.string().trim().max(120).nullish().transform((s) => s || null),
  tanque_diesel_l: z.number().positive('Tanque de diesel deve ser > 0').max(99999),
  tanque_arla_l: z.number().min(0).max(9999).nullish().transform((n) => (n === undefined ? null : n)),
  usa_roleta: z.boolean(),
  usa_arla: z.boolean(),
  abastecimento_diario_obrigatorio: z.boolean(),
  controla_pendencia: z.boolean(),
  ativo: z.boolean().default(true),
  observacao: z.string().trim().max(500).nullish().transform((s) => s || null),
});
export type VeiculoEntrada = z.infer<typeof veiculoSchema>;
export const veiculoEditarSchema = veiculoSchema.partial();

/** Leitura da roleta: número OU motivo de não leitura. */
export const leituraSchema = z.object({
  roleta: inteiroBR.optional(),
  roleta_nao_lida_motivo: z.string().trim().max(200).nullish(),
  confirma_leitura: boolForm.optional(),
});

/** Campos de texto do multipart do lançamento. */
export const abastecimentoSchema = leituraSchema.extend({
  veiculo_id: z.string().uuid(),
  arla_l: decimalBR.optional(),
  /** Vazio só vale se o campo de combustível estiver desligado ou opcional. */
  diesel_l: decimalBR.optional(),
  odometro_km: inteiroBR.optional(),
  registrado_em_aparelho: z.string().datetime({ offset: true }).nullish(),
  /** JSON com os campos extras ({ id: valor }); no multipart chega como texto. */
  extras: z.union([z.string(), z.record(z.string(), z.unknown())]).nullish(),
});

export const abastecimentoEditarSchema = leituraSchema.extend({
  arla_l: decimalBR.optional(),
  diesel_l: decimalBR.optional(),
  odometro_km: inteiroBR.optional(),
  extras: z.record(z.string(), z.unknown()).nullish(),
  justificativa: z.string().trim().max(500).nullish(),
});

/** Concluir lançamento: só os campos que ficaram em branco (multipart; a foto vem como arquivo). */
export const abastecimentoConcluirSchema = leituraSchema.extend({
  arla_l: decimalBR.optional(),
  diesel_l: decimalBR.optional(),
  odometro_km: inteiroBR.optional(),
});

export const marcarNaoAbastecidoSchema = leituraSchema.extend({
  situacao: z.literal('NAO_ABASTECIDO'),
  motivo_id: z.string().uuid().nullish(),
  ciencia: z.boolean().optional(),
  observacao: z.string().trim().max(500).nullish(),
});
export const desfazerSchema = z.object({ situacao: z.literal('PENDENTE') });
export const marcacaoSchema = z.union([marcarNaoAbastecidoSchema, desfazerSchema]);

export const loteSchema = z.object({
  itens: z
    .array(z.object({ veiculo_id: z.string().uuid(), roleta: inteiroBR.optional() }))
    .min(1, 'Selecione pelo menos um veículo')
    .max(500),
  motivo_id: z.string().uuid().nullish(),
  ciencia: z.boolean().optional(),
  observacao: z.string().trim().max(500).nullish(),
});

export const justificativaSchema = z.object({ justificativa: z.string().trim().min(3, 'Informe a justificativa').max(500) });

export const motivoSchema = z.object({
  descricao: z.string().trim().min(2).max(80),
  ativo: z.boolean().optional(),
  ordem: z.number().int().min(0).max(999).optional(),
});

/** Converte S/N, SIM/NAO, 1/0, true/false. */
export function parseBoolCSV(v: string | undefined | null): boolean | null {
  if (v === undefined || v === null) return null;
  const s = v.trim().toUpperCase();
  if (['S', 'SIM', '1', 'TRUE', 'V', 'Y', 'YES'].includes(s)) return true;
  if (['N', 'NAO', 'NÃO', '0', 'FALSE', 'F', 'NO'].includes(s)) return false;
  return null;
}
