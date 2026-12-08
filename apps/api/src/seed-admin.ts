// Cria o primeiro administrador a partir do .env, só se a tabela de usuários estiver vazia.
import { prisma } from './db';
import { env } from './env';
import { hashSenha } from './lib/senha';

const total = await prisma.usuarios.count();
if (total > 0) {
  console.log(`[seed-admin] ${total} usuário(s) já cadastrado(s): nada a fazer.`);
} else {
  if (!env.ADMIN_SENHA_INICIAL || env.ADMIN_SENHA_INICIAL.length < 6) {
    console.error('[seed-admin] ERRO: defina ADMIN_SENHA_INICIAL no .env com pelo menos 6 caracteres.');
    await prisma.$disconnect();
    process.exit(1);
  }
  await prisma.usuarios.create({
    data: { nome: env.ADMIN_NOME, login: env.ADMIN_LOGIN, perfil: 'ADMIN', senha_hash: await hashSenha(env.ADMIN_SENHA_INICIAL), trocar_senha: true },
  });
  console.log(`[seed-admin] administrador "${env.ADMIN_LOGIN}" criado. Troque a senha no primeiro acesso.`);
}
await prisma.$disconnect();
