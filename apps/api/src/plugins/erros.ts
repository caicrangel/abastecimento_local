import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { AppError } from '../lib/erros';

export async function errosPlugin(app: FastifyInstance) {
  app.setErrorHandler((e, req, reply) => {
    if (e instanceof AppError) {
      return reply.status(e.status).send({ erro: e.codigo, mensagem: e.message, ...e.extra });
    }
    if (e instanceof ZodError) {
      const campos: Record<string, string> = {};
      for (const i of e.issues) campos[i.path.join('.') || '_'] = i.message;
      const primeira = e.issues[0];
      return reply.status(400).send({
        erro: 'VALIDACAO',
        mensagem: primeira ? `${primeira.path.join('.') ? primeira.path.join('.') + ': ' : ''}${primeira.message}` : 'Dados inválidos',
        campos,
      });
    }
    const err = e as { statusCode?: number; code?: string; message: string };
    if (err.code === 'FST_REQ_FILE_TOO_LARGE' || err.statusCode === 413) {
      return reply.status(413).send({ erro: 'FOTO_INVALIDA', mensagem: 'Arquivo grande demais (máx. 8 MB).' });
    }
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ erro: 'VALIDACAO', mensagem: err.message });
    }
    req.log.error({ err: e }, 'erro não tratado');
    return reply.status(500).send({ erro: 'ERRO_INTERNO', mensagem: 'Erro interno. Tente de novo; se persistir, avise o administrador.' });
  });

}
