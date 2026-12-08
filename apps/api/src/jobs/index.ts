import type { FastifyBaseLogger } from 'fastify';
import { dataReferencia, minutosDoDia, partesLocais } from '@cbh/shared';
import { prisma } from '../db';
import { env } from '../env';
import { obterConfig } from '../lib/config';
import { AppError } from '../lib/erros';
import { apagarFoto } from '../lib/fotos';
import { isoData } from '../lib/util';
import { abrirMovimento, fecharMovimento, movimentoAberto } from '../services/movimentos';

/** Fechamento automático de segurança (RN-09): só fecha sem pendentes e sem leituras faltando. */
export async function jobFechamento(log: FastifyBaseLogger, agora = new Date()) {
  const cfg = await obterConfig();
  if (!cfg.fechamento_automatico) return null;
  const m = await movimentoAberto();
  if (!m) return null;
  const dataRefAgora = dataReferencia(agora, cfg.movimento_hora_fim, env.TZ);
  if (isoData(m.data_referencia)! >= dataRefAgora) return null; // turno ainda não terminou
  try {
    await fecharMovimento(m.id, null, true);
    log.warn({ movimento: isoData(m.data_referencia) }, 'movimento fechado automaticamente');
    return 'FECHADO';
  } catch (e) {
    if (e instanceof AppError) return e.codigo; // continua aberto; dashboard mostra alerta crítico
    throw e;
  }
}

/** Abertura automática (desligada por padrão). */
export async function jobAbertura(log: FastifyBaseLogger, agora = new Date()) {
  const cfg = await obterConfig();
  if (!cfg.abertura_automatica) return null;
  const p = partesLocais(agora, env.TZ);
  const min = p.hora * 60 + p.minuto;
  const ini = minutosDoDia(cfg.movimento_hora_inicio);
  const fim = minutosDoDia(cfg.movimento_hora_fim);
  const dentroDoTurno = ini > fim ? min >= ini || min < fim : min >= ini && min < fim;
  if (!dentroDoTurno) return null;
  if (await movimentoAberto()) return null;
  const admin = await prisma.usuarios.findFirst({ where: { perfil: 'ADMIN', ativo: true }, orderBy: { criado_em: 'asc' } });
  if (!admin) return null;
  try {
    await abrirMovimento(admin.id, agora);
    log.warn('movimento aberto automaticamente');
    return 'ABERTO';
  } catch (e) {
    if (e instanceof AppError) return e.codigo;
    throw e;
  }
}

/** Retenção das fotos (RN-08): apaga arquivos antigos e mantém os dados do lançamento. */
export async function jobRetencaoFotos(log: FastifyBaseLogger) {
  const cfg = await obterConfig();
  const limite = new Date(Date.now() - cfg.retencao_fotos_dias * 86_400_000);
  const antigas = await prisma.abastecimentos.findMany({
    where: { registrado_em: { lt: limite }, foto_path: { not: 'REMOVIDA' } },
    select: { id: true, foto_path: true },
    take: 2000,
  });
  for (const a of antigas) {
    await apagarFoto(a.foto_path);
    await prisma.abastecimentos.update({ where: { id: a.id }, data: { foto_path: 'REMOVIDA' } });
  }
  if (antigas.length) log.warn({ quantidade: antigas.length }, 'fotos removidas pela retenção');
  return antigas.length;
}

export function iniciarJobs(log: FastifyBaseLogger) {
  let rodando = false;
  const minuto = setInterval(async () => {
    if (rodando) return;
    rodando = true;
    try {
      await jobFechamento(log);
      await jobAbertura(log);
    } catch (e) {
      log.error({ err: e }, 'falha no job de movimento');
    } finally {
      rodando = false;
    }
  }, 60_000);
  const retencao = async () => {
    try {
      await jobRetencaoFotos(log);
    } catch (e) {
      log.error({ err: e }, 'falha no job de retenção de fotos');
    }
  };
  const diario = setInterval(retencao, 6 * 3600_000);
  setTimeout(retencao, 30_000);
  return () => {
    clearInterval(minuto);
    clearInterval(diario);
  };
}
