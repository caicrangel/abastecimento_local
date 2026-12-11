import type { FastifyBaseLogger } from 'fastify';
import { prisma } from '../db';
import { obterConfig } from '../lib/config';
import { apagarFoto, caminhosFotosExtras, lerFotosExtras } from '../lib/fotos';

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
  // fotos dos campos extras (ex.: "Água conferida?" com foto)
  const comExtras = await prisma.abastecimentos.findMany({
    where: { registrado_em: { lt: limite }, NOT: { fotos_extras: { equals: {} } } },
    select: { id: true, fotos_extras: true },
    take: 2000,
  });
  let extras = 0;
  for (const a of comExtras) {
    const f = lerFotosExtras(a.fotos_extras);
    const vivos = caminhosFotosExtras(f);
    if (!vivos.length) continue;
    for (const c of vivos) await apagarFoto(c);
    extras += vivos.length;
    await prisma.abastecimentos.update({
      where: { id: a.id },
      data: { fotos_extras: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { ...v, path: 'REMOVIDA' }])) },
    });
  }
  if (antigas.length || extras) log.warn({ quantidade: antigas.length, extras }, 'fotos removidas pela retenção');
  return antigas.length + extras;
}

export function iniciarJobs(log: FastifyBaseLogger) {
  // o movimento não abre nem fecha por horário: quem abre e fecha é o abastecedor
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
    clearInterval(diario);
  };
}
