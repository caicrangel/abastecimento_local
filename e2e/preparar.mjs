// Prepara o banco do E2E: migrations → dados de demonstração (zerando) → admin com senha conhecida.
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(raiz, 'apps/api');
const env = { ...process.env, ADMIN_LOGIN: 'admin', ADMIN_SENHA_INICIAL: 'admin123' };
const url = new URL(process.env.DATABASE_URL);
const banco = url.pathname.slice(1);

// cria o banco se não existir
const require = createRequire(path.join(api, 'package.json'));
const { PrismaClient } = require('@prisma/client');
const adminUrl = new URL(url); adminUrl.pathname = '/postgres';
const p0 = new PrismaClient({ datasourceUrl: adminUrl.toString() });
const existe = await p0.$queryRawUnsafe(`SELECT 1 FROM pg_database WHERE datname = $1`, banco);
if (!existe.length) await p0.$executeRawUnsafe(`CREATE DATABASE "${banco}"`);
await p0.$disconnect();

const rodar = (cmd) => execSync(cmd, { cwd: api, env, stdio: 'inherit' });
rodar('npx prisma migrate deploy');
rodar('node dist/seed-demo.js --limpar');
rodar('node dist/seed-admin.js');

// e2e: admin já com senha definitiva; configurações de fábrica
const p = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
await p.usuarios.updateMany({ where: { login: 'admin' }, data: { trocar_senha: false } });
await p.configuracoes.deleteMany({});
await p.$disconnect();
console.log('\n[e2e] banco pronto');
