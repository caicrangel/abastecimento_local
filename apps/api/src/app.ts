import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './env';
import { authPlugin } from './plugins/auth';
import { errosPlugin } from './plugins/erros';
import { segurancaPlugin } from './plugins/seguranca';
import { authRotas } from './modules/auth';
import { usuariosRotas } from './modules/usuarios';
import { veiculosRotas } from './modules/veiculos';
import { movimentosRotas } from './modules/movimentos';
import { abastecimentosRotas } from './modules/abastecimentos';
import { dashboardRotas } from './modules/dashboard';
import { relatoriosRotas } from './modules/relatorios';
import { configuracoesRotas } from './modules/configuracoes';
import { rodizioRotas } from './modules/rodizio';
import { FOTO_MAX_BYTES } from './lib/fotos';
import { prisma } from './db';

export async function construirApp(opts: { logger?: boolean } = {}) {
  const app = Fastify({
    logger: opts.logger === false ? false : { level: env.LOG_LEVEL },
    disableRequestLogging: !env.LOG_REQUISICOES,
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: FOTO_MAX_BYTES, files: 1, fields: 30 } });
  // chamados direto (sem register) para valer em todas as rotas, sem encapsulamento
  await errosPlugin(app);
  await segurancaPlugin(app);
  await authPlugin(app);

  app.get('/api/health', { config: { publico: true } }, async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, hora: new Date() };
  });

  await app.register(authRotas);
  await app.register(usuariosRotas);
  await app.register(veiculosRotas);
  await app.register(movimentosRotas);
  await app.register(abastecimentosRotas);
  await app.register(dashboardRotas);
  await app.register(relatoriosRotas);
  await app.register(configuracoesRotas);
  await app.register(rodizioRotas);

  // Front (build do Vite) servido pelo próprio Fastify, com fallback para index.html
  const aqui = path.dirname(fileURLToPath(import.meta.url));
  const publico = env.PUBLIC_DIR || [path.join(aqui, '../public'), path.join(aqui, '../../web/dist')].find((p) => existsSync(p));
  if (publico && existsSync(publico)) {
    await app.register(fastifyStatic, {
      root: publico,
      wildcard: false,
      index: ['index.html'],
      setHeaders: (res, caminho) => {
        // a página nunca fica guardada (nem no "voltar" do navegador): sempre confere a sessão no servidor
        if (caminho.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
        else if (caminho.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ erro: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' });
      if (req.method !== 'GET') return reply.status(404).send();
      reply.header('Cache-Control', 'no-store');
      return reply.sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.status(404).send({ erro: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' }));
  }
  return app;
}
