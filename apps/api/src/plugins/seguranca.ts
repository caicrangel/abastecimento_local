import type { FastifyInstance } from 'fastify';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Pedido que muda dados vindo de outro site (CSRF): o cookie SameSite já barra; isto é a segunda trava. */
function origemEstranha(origin: string | undefined, host: string | undefined) {
  if (!origin || !host) return false; // sem Origin (apps, curl, testes): não dá para julgar
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

export async function segurancaPlugin(app: FastifyInstance) {
  app.addHook('onRequest', async (req, reply) => {
    if (METODOS_SEGUROS.has(req.method) || !req.url.startsWith('/api/')) return;
    // req.host: Host do pedido (ou X-Forwarded-Host atrás de proxy confiável), com a porta
    if (origemEstranha(req.headers.origin, req.host)) {
      return reply.status(403).send({ erro: 'ORIGEM_INVALIDA', mensagem: 'Pedido de outra origem recusado.' });
    }
  });

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Permissions-Policy', 'camera=(self), geolocation=(), microphone=(), payment=(), usb=()');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    reply.header('Cross-Origin-Resource-Policy', 'same-origin');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('Content-Security-Policy', CSP);
    // a logo tem endereço novo a cada imagem: pode ficar em cache (o cabeçalho vem da rota)
    const logo = req.url.startsWith('/api/configuracoes/logo/') && reply.statusCode === 200;
    if (req.url.startsWith('/api/') && !req.url.startsWith('/api/fotos/') && !logo) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });
}
