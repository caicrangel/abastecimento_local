import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Perfil } from '@prisma/client';
import { prisma } from '../db';
import { env } from '../env';
import { erro } from '../lib/erros';
import { hashToken, novoToken } from '../lib/senha';

export const COOKIE = 'cbh_sessao';

export interface UsuarioSessao {
  id: string;
  nome: string;
  login: string;
  perfil: Perfil;
  trocar_senha: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    usuario: UsuarioSessao | null;
  }
  interface FastifyContextConfig {
    publico?: boolean;
    admin?: boolean;
    /** admin ou conferente (consulta) */
    leitura?: boolean;
    /** permitido mesmo com senha provisória */
    permitirTrocaPendente?: boolean;
  }
}

export async function criarSessao(req: FastifyRequest, reply: FastifyReply, usuarioId: string) {
  // entrar de novo no mesmo aparelho descarta a sessão anterior dele (não fica token órfão valendo)
  const antigo = req.cookies[COOKIE];
  if (antigo) await prisma.sessoes.deleteMany({ where: { id: hashToken(antigo) } });
  const token = novoToken();
  const expira = new Date(Date.now() + env.SESSAO_HORAS * 3600_000);
  await prisma.sessoes.create({
    data: {
      id: hashToken(token),
      usuario_id: usuarioId,
      expira_em: expira,
      user_agent: (req.headers['user-agent'] ?? '').slice(0, 300),
      ip: req.ip,
    },
  });
  reply.setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: env.COOKIE_SECURE,
    path: '/',
    expires: expira,
  });
}

export async function encerrarSessao(req: FastifyRequest, reply: FastifyReply) {
  const token = req.cookies[COOKIE];
  if (token) await prisma.sessoes.deleteMany({ where: { id: hashToken(token) } });
  reply.clearCookie(COOKIE, { path: '/', httpOnly: true, sameSite: 'strict', secure: env.COOKIE_SECURE });
  // Sem "Clear-Site-Data: cache": o navegador segura a resposta segundos apagando o cache do site.
  // Não precisa: nada com dado de usuário vai para o cache (API e páginas no-store; fotos private, no-store).
}

/** Encerra as outras sessões do usuário (troca de senha): só o aparelho atual continua. */
export async function encerrarOutrasSessoes(req: FastifyRequest, usuarioId: string) {
  const token = req.cookies[COOKIE];
  await prisma.sessoes.deleteMany({ where: { usuario_id: usuarioId, ...(token ? { NOT: { id: hashToken(token) } } : {}) } });
}

export async function authPlugin(app: FastifyInstance) {
  app.decorateRequest('usuario', null);

  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    const cfg = req.routeOptions.config ?? {};
    const token = req.cookies[COOKIE];
    if (token) {
      const s = await prisma.sessoes.findUnique({ where: { id: hashToken(token) }, include: { usuario: true } });
      if (s && s.expira_em > new Date() && s.usuario.ativo) {
        const u = s.usuario;
        req.usuario = { id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, trocar_senha: u.trocar_senha };
      } else if (s) {
        await prisma.sessoes.delete({ where: { id: s.id } }).catch(() => undefined);
      }
    }
    if (cfg.publico) return;
    if (!req.usuario) throw erro(401, 'NAO_AUTENTICADO', 'Sua sessão expirou. Entre novamente.');
    if (req.usuario.trocar_senha && !cfg.permitirTrocaPendente) {
      throw erro(403, 'TROCAR_SENHA', 'Troque a senha provisória para continuar.');
    }
    const perfil = req.usuario.perfil;
    // conferente só consulta: nada que altere dados (fora sair e trocar a própria senha)
    if (perfil === 'CONFERENTE' && !['GET', 'HEAD'].includes(req.method) && !cfg.permitirTrocaPendente) {
      throw erro(403, 'SEM_PERMISSAO', 'O perfil conferente é só de consulta.');
    }
    if (cfg.leitura && (perfil === 'ADMIN' || perfil === 'CONFERENTE')) return;
    if (cfg.admin && perfil !== 'ADMIN') {
      throw erro(403, 'SEM_PERMISSAO', 'Apenas o administrador pode fazer isso.');
    }
  });
}

export function usuarioDe(req: FastifyRequest): UsuarioSessao {
  if (!req.usuario) throw erro(401, 'NAO_AUTENTICADO', 'Entre novamente.');
  return req.usuario;
}

// ---- Rate limit do login (5 tentativas / 15 min por login+IP)
const tentativas = new Map<string, number[]>();
const JANELA = 15 * 60_000;
export function loginBloqueado(chave: string): number {
  const agora = Date.now();
  const lista = (tentativas.get(chave) ?? []).filter((t) => agora - t < JANELA);
  tentativas.set(chave, lista);
  if (lista.length >= 5) return Math.ceil((JANELA - (agora - lista[0])) / 60_000);
  return 0;
}
export function registrarFalha(chave: string) {
  const l = tentativas.get(chave) ?? [];
  l.push(Date.now());
  tentativas.set(chave, l);
}
export function limparFalhas(chave: string) {
  tentativas.delete(chave);
}
export function _resetRateLimit() {
  tentativas.clear();
}
