function bool(v: string | undefined, padrao: boolean) {
  if (v === undefined || v === '') return padrao;
  return ['1', 'true', 'sim', 's', 'yes', 'on'].includes(v.toLowerCase());
}
function int(v: string | undefined, padrao: number) {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : padrao;
}

export const env = {
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  PORT: int(process.env.PORT, 3000),
  HOST: process.env.HOST ?? '0.0.0.0',
  TZ: process.env.TZ || 'America/Sao_Paulo',
  DATABASE_URL: process.env.DATABASE_URL ?? '',
  FOTOS_DIR: process.env.FOTOS_DIR ?? './dados/fotos',
  PUBLIC_DIR: process.env.PUBLIC_DIR ?? '',
  ADMIN_LOGIN: (process.env.ADMIN_LOGIN ?? 'admin').toLowerCase(),
  ADMIN_NOME: process.env.ADMIN_NOME ?? 'Administrador',
  ADMIN_SENHA_INICIAL: process.env.ADMIN_SENHA_INICIAL ?? '',
  ABERTURA_AUTOMATICA: bool(process.env.ABERTURA_AUTOMATICA, false),
  FECHAMENTO_AUTOMATICO: bool(process.env.FECHAMENTO_AUTOMATICO, true),
  MOVIMENTO_HORA_INICIO: process.env.MOVIMENTO_HORA_INICIO || '18:00',
  MOVIMENTO_HORA_FIM: process.env.MOVIMENTO_HORA_FIM || '06:00',
  JANELA_CORRECAO_MIN: int(process.env.JANELA_CORRECAO_MIN, 10),
  ROLETA_SALTO_MAX: int(process.env.ROLETA_SALTO_MAX, 3000),
  SESSAO_HORAS: int(process.env.SESSAO_HORAS, 14),
  COOKIE_SECURE: bool(process.env.COOKIE_SECURE, false),
  TRUST_PROXY: bool(process.env.TRUST_PROXY, false),
  LOG_REQUISICOES: bool(process.env.LOG_REQUISICOES, false),
  LOG_LEVEL: process.env.LOG_LEVEL || 'warn',
  JOBS: bool(process.env.JOBS, true),
};
