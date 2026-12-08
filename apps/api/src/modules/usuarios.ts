import type { FastifyInstance } from 'fastify';
import { usuarioCriarSchema, usuarioEditarSchema } from '@cbh/shared';
import { prisma } from '../db';
import { auditar } from '../lib/auditoria';
import { erro, isUniqueViolation } from '../lib/erros';
import { hashSenha, senhaProvisoria } from '../lib/senha';
import { usuarioDe } from '../plugins/auth';

const publico = (u: { id: string; nome: string; login: string; perfil: string; ativo: boolean; trocar_senha: boolean; ultimo_acesso: Date | null; criado_em: Date }) => ({
  id: u.id,
  nome: u.nome,
  login: u.login,
  perfil: u.perfil,
  ativo: u.ativo,
  trocar_senha: u.trocar_senha,
  ultimo_acesso: u.ultimo_acesso,
  criado_em: u.criado_em,
});

export async function usuariosRotas(app: FastifyInstance) {
  const admin = { config: { admin: true } };

  app.get('/api/usuarios', admin, async () => {
    const lista = await prisma.usuarios.findMany({ orderBy: [{ ativo: 'desc' }, { nome: 'asc' }] });
    return lista.map(publico);
  });

  // só nomes (filtros de relatórios e movimentos): admin e conferente
  app.get('/api/usuarios/nomes', { config: { admin: true, leitura: true } }, async () =>
    prisma.usuarios.findMany({ orderBy: { nome: 'asc' }, select: { id: true, nome: true, perfil: true, ativo: true } }),
  );

  app.post('/api/usuarios', admin, async (req, reply) => {
    const eu = usuarioDe(req);
    const d = usuarioCriarSchema.parse(req.body);
    try {
      const u = await prisma.usuarios.create({
        data: { nome: d.nome, login: d.login, perfil: d.perfil, senha_hash: await hashSenha(d.senha), trocar_senha: true },
      });
      await auditar(prisma, { entidade: 'usuario', entidade_id: u.id, acao: 'CRIAR', depois: { nome: u.nome, login: u.login, perfil: u.perfil }, usuario_id: eu.id });
      return reply.status(201).send(publico(u));
    } catch (e) {
      if (isUniqueViolation(e)) throw erro(409, 'CONFLITO', `O login "${d.login}" já existe.`, { campos: { login: 'Já existe' } });
      throw e;
    }
  });

  app.patch<{ Params: { id: string } }>('/api/usuarios/:id', admin, async (req) => {
    const eu = usuarioDe(req);
    const d = usuarioEditarSchema.parse(req.body);
    const antes = await prisma.usuarios.findUnique({ where: { id: req.params.id } });
    if (!antes) throw erro(404, 'NAO_ENCONTRADO', 'Usuário não encontrado.');
    if (antes.id === eu.id && (d.ativo === false || (d.perfil && d.perfil !== 'ADMIN'))) {
      throw erro(400, 'VALIDACAO', 'Você não pode inativar nem rebaixar o seu próprio usuário.');
    }
    if (antes.perfil === 'ADMIN' && (d.ativo === false || (d.perfil && d.perfil !== 'ADMIN'))) {
      const outros = await prisma.usuarios.count({ where: { perfil: 'ADMIN', ativo: true, id: { not: antes.id } } });
      if (!outros) throw erro(400, 'VALIDACAO', 'É preciso manter pelo menos um administrador ativo.');
    }
    try {
      const u = await prisma.usuarios.update({ where: { id: antes.id }, data: d });
      // inativar encerra imediatamente as sessões
      if (d.ativo === false) await prisma.sessoes.deleteMany({ where: { usuario_id: u.id } });
      await auditar(prisma, {
        entidade: 'usuario',
        entidade_id: u.id,
        acao: 'EDITAR',
        antes: { nome: antes.nome, login: antes.login, perfil: antes.perfil, ativo: antes.ativo },
        depois: d,
        usuario_id: eu.id,
      });
      return publico(u);
    } catch (e) {
      if (isUniqueViolation(e)) throw erro(409, 'CONFLITO', 'Esse login já existe.', { campos: { login: 'Já existe' } });
      throw e;
    }
  });

  app.post<{ Params: { id: string } }>('/api/usuarios/:id/resetar-senha', admin, async (req) => {
    const eu = usuarioDe(req);
    const u = await prisma.usuarios.findUnique({ where: { id: req.params.id } });
    if (!u) throw erro(404, 'NAO_ENCONTRADO', 'Usuário não encontrado.');
    const senha = senhaProvisoria();
    await prisma.usuarios.update({ where: { id: u.id }, data: { senha_hash: await hashSenha(senha), trocar_senha: true } });
    await prisma.sessoes.deleteMany({ where: { usuario_id: u.id } });
    await auditar(prisma, { entidade: 'usuario', entidade_id: u.id, acao: 'RESETAR_SENHA', usuario_id: eu.id });
    return { senha_provisoria: senha };
  });
}
