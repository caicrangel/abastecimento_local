import { CONFIG_PADRAO, configSchema, mesclarConfig, migrarCamposAntigos, type Config } from '@cbh/shared';
import { prisma } from '../db';
import { env } from '../env';

/** Padrões = especificação, sobrescritos pelo .env, sobrescritos pelo que foi salvo na tela Configurações. */
function padraoComEnv(): Config {
  return mesclarConfig(CONFIG_PADRAO, {
    janela_correcao_min: env.JANELA_CORRECAO_MIN,
    roleta_salto_max: env.ROLETA_SALTO_MAX,
  });
}

let cache: { valor: Config; em: number } | null = null;

export async function obterConfig(): Promise<Config> {
  if (cache && Date.now() - cache.em < 30_000) return cache.valor;
  const linhas = await prisma.configuracoes.findMany();
  const salvo: Record<string, unknown> = {};
  // chaves com '_' guardam arquivos (logo), não regras
  for (const l of linhas) if (!l.chave.startsWith('_')) salvo[l.chave] = l.valor;
  let c = mesclarConfig(padraoComEnv(), migrarCamposAntigos(salvo) as Partial<Config>);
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
