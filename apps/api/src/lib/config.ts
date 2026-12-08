import { CONFIG_PADRAO, configSchema, mesclarConfig, type Config } from '@cbh/shared';
import { prisma } from '../db';
import { env } from '../env';

/** Padrões = especificação, sobrescritos pelo .env, sobrescritos pelo que foi salvo na tela Configurações. */
function padraoComEnv(): Config {
  return mesclarConfig(CONFIG_PADRAO, {
    movimento_hora_inicio: env.MOVIMENTO_HORA_INICIO,
    movimento_hora_fim: env.MOVIMENTO_HORA_FIM,
    abertura_automatica: env.ABERTURA_AUTOMATICA,
    fechamento_automatico: env.FECHAMENTO_AUTOMATICO,
    janela_correcao_min: env.JANELA_CORRECAO_MIN,
    roleta_salto_max: env.ROLETA_SALTO_MAX,
  });
}

let cache: { valor: Config; em: number } | null = null;

export async function obterConfig(): Promise<Config> {
  if (cache && Date.now() - cache.em < 30_000) return cache.valor;
  const linhas = await prisma.configuracoes.findMany();
  const salvo: Record<string, unknown> = {};
  for (const l of linhas) salvo[l.chave] = l.valor;
  let c = mesclarConfig(padraoComEnv(), salvo as Partial<Config>);
  const v = configSchema.safeParse(c);
  if (!v.success) c = padraoComEnv(); // configuração corrompida não derruba o app
  cache = { valor: c, em: Date.now() };
  return c;
}

export function invalidarConfig() {
  cache = null;
}

export function padraoConfig() {
  return padraoComEnv();
}
