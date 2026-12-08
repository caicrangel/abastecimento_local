import type { FastifyInstance } from 'fastify';
import { loginSchema, trocarSenhaSchema } from '@cbh/shared';
import { prisma } from '../db';
import { erro } from '../lib/erros';
import { hashSenha, verificarSenha } from '../lib/senha';

// login inexistente também gasta o tempo de um argon2 (não dá para descobrir logins pelo tempo de resposta)
const HASH_FALSO = hashSenha('senha-que-nao-existe-' + Math.random());
import { auditar } from '../lib/auditoria';
import { criarSessao, encerrarOutrasSessoes, encerrarSessao, limparFalhas, loginBloqueado, registrarFalha, usuarioDe } from '../plugins/auth';

export async function authRotas(app: FastifyInstance) {
  app.post('/api/auth/login', { config: { publico: true } }, async (req, reply) => {
    const { login, senha } = loginSchema.parse(req.body);
    const chave = `${login}|${req.ip}`;
    const min = loginBloqueado(chave);
    if (min) throw erro(429, 'MUITAS_TENTATIVAS', `Muitas tentativas. Tente de novo em ${min} min.`);
    const u = await prisma.usuarios.findUnique({ where: { login } });
    const confere = await verificarSenha(u?.senha_hash ?? (await HASH_FALSO), senha);
    if (!u || !confere) {
      registrarFalha(chave);
      throw erro(401, 'CREDENCIAIS_INVALIDAS', 'Usuário ou senha incorretos.');
    }
    if (!u.ativo) throw erro(403, 'USUARIO_INATIVO', 'Usuário inativo. Fale com o administrador.');
    limparFalhas(chave);
    await criarSessao(req, reply, u.id);
    await prisma.usuarios.update({ where: { id: u.id }, data: { ultimo_acesso: new Date() } });
    return { id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, trocar_senha: u.trocar_senha };
  });

  app.post('/api/auth/logout', { config: { publico: true } }, async (req, reply) => {
    await encerrarSessao(req, reply);
    return { ok: true };
  });

  app.get('/api/auth/me', { config: { publico: true } }, async (req) => {
    if (!req.usuario) throw erro(401, 'NAO_AUTENTICADO', 'Não autenticado.');
    return req.usuario;
  });

  app.post('/api/auth/trocar-senha', { config: { permitirTrocaPendente: true } }, async (req) => {
    const u = usuarioDe(req);
    const { senha_atual, nova_senha } = trocarSenhaSchema.parse(req.body);
    const db = await prisma.usuarios.findUniqueOrThrow({ where: { id: u.id } });
    if (!(await verificarSenha(db.senha_hash, senha_atual))) throw erro(400, 'VALIDACAO', 'A senha atual está incorreta.', { campos: { senha_atual: 'Incorreta' } });
    if (senha_atual === nova_senha) throw erro(400, 'VALIDACAO', 'A nova senha precisa ser diferente da atual.', { campos: { nova_senha: 'Igual à atual' } });
    await prisma.usuarios.update({ where: { id: u.id }, data: { senha_hash: await hashSenha(nova_senha), trocar_senha: false } });
    await encerrarOutrasSessoes(req, u.id);
    await auditar(prisma, { entidade: 'usuario', entidade_id: u.id, acao: 'TROCAR_SENHA', usuario_id: u.id });
    return { ok: true };
  });
}
