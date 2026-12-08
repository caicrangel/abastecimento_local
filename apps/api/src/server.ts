import { construirApp } from './app';
import { env } from './env';
import { iniciarJobs } from './jobs';
import { prisma } from './db';

const app = await construirApp();
const parar = env.JOBS ? iniciarJobs(app.log) : () => undefined;

const encerrar = async () => {
  parar();
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGTERM', encerrar);
process.on('SIGINT', encerrar);

await app.listen({ port: env.PORT, host: env.HOST });
console.log(`CBH Abastecimento ouvindo em http://${env.HOST}:${env.PORT}`);
