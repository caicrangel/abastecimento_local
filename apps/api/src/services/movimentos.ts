import { randomUUID } from 'node:crypto';
import type { Prisma, veiculos } from '@prisma/client';
import {
  calcularLeitura,
  calcularRotulos,
  dataLocalISO,
  partesLocais,
  somarDias,
  formatDataBR,
  formatHoraBR,
  FLAGS,
  verificarFechamento,
  type Config,
  camposAConcluir,
  configDoDia,
  diaDaSemana,
  exigeCampo,
  pedeCampo,
} from '@cbh/shared';
import { prisma, type Tx } from '../db';
import { env } from '../env';
import { auditar } from '../lib/auditoria';
import { apagarFoto, caminhosFotosExtras, lerFotosExtras } from '../lib/fotos';
import { rodizioDoMovimento, type RodizioVeiculo } from './rodizio';
import { obterConfig } from '../lib/config';
import { erro, isUniqueViolation } from '../lib/erros';
import { dataDB, isoData, num, ordenarNumero } from '../lib/util';

export const fuso = () => env.TZ;

/**
 * O abastecedor corrige os próprios lançamentos/marcações fora da janela de minutos
 * enquanto o movimento estiver aberto (e a opção estiver ligada). Não depende de horário.
 */
export async function noPlantaoAtual(m: { status: string }) {
  const cfg = await obterConfig();
  return cfg.abastecedor_corrige_no_plantao && m.status === 'ABERTO';
}

/**
 * Data de hoje no fuso da garagem. O movimento pertence ao dia em que foi ABERTO:
 * aberto dia 07 às 17:00 e fechado dia 08 às 05:00 é o movimento de 07.
 */
export function hojeLocal(agora = new Date()) {
  return dataLocalISO(agora, fuso());
}

/** Aberto há mais de 24 h: provavelmente esqueceram de fechar (só aviso; ele continua valendo). */
export const HORAS_ATRASO = 24;
export function estaAtrasado(m: { status: string; aberto_em: Date | string }, agora = new Date()) {
  return m.status === 'ABERTO' && agora.getTime() - new Date(m.aberto_em).getTime() > HORAS_ATRASO * 3600_000;
}

/** Horas (no fuso local) da abertura até o fechamento/agora, para o gráfico de lançamentos por hora. */
export function horasDoMovimento(m: { aberto_em: Date | string; fechado_em?: Date | string | null }, agora = new Date()) {
  const ini = new Date(m.aberto_em).getTime();
  const fim = Math.max(ini, (m.fechado_em ? new Date(m.fechado_em) : agora).getTime());
  const horas: number[] = [];
  for (let t = ini - (ini % 3600_000); t <= fim && horas.length < 24; t += 3600_000) {
    const h = partesLocais(new Date(t), fuso()).hora;
    if (!horas.includes(h)) horas.push(h);
  }
  return horas;
}

export async function movimentoAberto(tx: Tx = prisma) {
  return tx.movimentos.findFirst({ where: { status: 'ABERTO' } });
}

export async function exigirMovimentoAberto(tx: Tx, movimentoId?: string) {
  const m = movimentoId ? await tx.movimentos.findUnique({ where: { id: movimentoId } }) : await movimentoAberto(tx);
  if (!m) throw erro(409, 'SEM_MOVIMENTO_ABERTO', 'Nenhum movimento aberto. Abra o movimento no Painel.');
  if (m.status !== 'ABERTO') throw erro(409, 'MOVIMENTO_FECHADO', `O movimento de ${formatDataBR(isoData(m.data_referencia))} está fechado.`);
  return m;
}

/** Configuração como vale no dia do movimento: campos marcados para outros dias da semana ficam desligados. */
export function doDia(cfg: Config, m: { data_referencia: Date }): Config {
  return configDoDia(cfg, diaDaSemana(isoData(m.data_referencia)!));
}

// ------------------------------------------------------------------ leitura da roleta (RN-06)

export interface DadosLeitura {
  roleta?: number | null;
  roleta_nao_lida_motivo?: string | null;
  confirma_leitura?: boolean;
}

export async function leituraAnterior(tx: Tx, veiculoId: string, dataRefIso: string) {
  const ant = await tx.movimento_veiculos.findFirst({
    where: { veiculo_id: veiculoId, roleta: { not: null }, movimento: { data_referencia: { lt: dataDB(dataRefIso) } } },
    orderBy: { movimento: { data_referencia: 'desc' } },
    select: { roleta: true, movimento: { select: { data_referencia: true } } },
  });
  if (!ant || ant.roleta === null) return null;
  const dataAnt = isoData(ant.movimento.data_referencia)!;
  const entre = await tx.movimentos.count({
    where: { data_referencia: { gt: dataDB(dataAnt), lte: dataDB(dataRefIso) } },
  });
  return { roleta: Number(ant.roleta), data_referencia: dataAnt, movimentosEntre: Math.max(1, entre) };
}

/** Valida a leitura e devolve os campos a gravar em movimento_veiculos. */
export async function processarLeitura(
  tx: Tx,
  veiculo: Pick<veiculos, 'id' | 'numero_ordem' | 'usa_roleta' | 'usa_arla' | 'tipo'>,
  dataRefIso: string,
  d: DadosLeitura,
  usuarioId: string,
  cfg: Config,
): Promise<Prisma.movimento_veiculosUncheckedUpdateInput> {
  if (!pedeCampo(cfg, 'roleta', veiculo)) {
    return { roleta: null, roleta_anterior: null, passageiros: null, movimentos_acumulados: null, roleta_nao_lida_motivo: null, roleta_flags: [] };
  }
  const motivoNaoLida = d.roleta_nao_lida_motivo?.trim() || null;
  if ((d.roleta === null || d.roleta === undefined) && !motivoNaoLida && !cfg.campos_sistema.roleta.obrigatorio) {
    // roleta opcional deixada em branco
    return { roleta: null, roleta_anterior: null, passageiros: null, movimentos_acumulados: null, roleta_nao_lida_motivo: null, roleta_flags: [] };
  }
  if ((d.roleta === null || d.roleta === undefined) && !motivoNaoLida) {
    throw erro(422, 'ROLETA_OBRIGATORIA', `Anote a roleta do ${veiculo.numero_ordem} ou marque "Não consegui ler a roleta" com o motivo.`);
  }
  if (d.roleta === null || d.roleta === undefined) {
    return {
      roleta: null,
      roleta_anterior: null,
      passageiros: null,
      movimentos_acumulados: null,
      roleta_nao_lida_motivo: motivoNaoLida,
      roleta_flags: [FLAGS.ROLETA_NAO_LIDA],
      roleta_lida_por: usuarioId,
      roleta_lida_em: new Date(),
    };
  }
  if (!Number.isInteger(d.roleta) || d.roleta < 0) throw erro(400, 'VALIDACAO', 'Roleta deve ser um número inteiro ≥ 0.');
  const ant = await leituraAnterior(tx, veiculo.id, dataRefIso);
  const r = calcularLeitura({
    roleta: d.roleta,
    anterior: ant,
    movimentosEntre: ant?.movimentosEntre,
    saltoMax: cfg.roleta_salto_max,
    confirma: d.confirma_leitura,
  });
  if (!r.ok) {
    const msg =
      r.exigeConfirmacao === 'ROLETA_MENOR'
        ? `Roleta ${d.roleta} menor que a última leitura (${ant!.roleta}). Confirme se houve troca ou zeramento.`
        : `Salto de ${d.roleta - ant!.roleta} passageiros (máx. ${cfg.roleta_salto_max}). Confirme a leitura.`;
    throw erro(422, 'ROLETA_CONFIRMAR', msg, { exige: r.exigeConfirmacao, anterior: ant!.roleta, numero_ordem: veiculo.numero_ordem });
  }
  return {
    roleta: BigInt(d.roleta),
    roleta_anterior: r.roleta_anterior === null ? null : BigInt(r.roleta_anterior),
    passageiros: r.passageiros,
    movimentos_acumulados: r.movimentos_acumulados,
    roleta_nao_lida_motivo: null,
    roleta_flags: r.flags,
    roleta_lida_por: usuarioId,
    roleta_lida_em: new Date(),
  };
}

// ------------------------------------------------------------------ abrir / fechar / reabrir

async function veiculosDaLista(tx: Tx) {
  return tx.veiculos.findMany({ where: { ativo: true, controla_pendencia: true }, select: { id: true } });
}

export async function abrirMovimento(usuarioId: string, agora = new Date()) {
  const dataRef = hojeLocal(agora);
  return prisma.$transaction(async (tx) => {
    // o movimento aberto continua até alguém fechar (passa da meia-noite e de um operador para o outro)
    const aberto = await movimentoAberto(tx);
    if (aberto) {
      const d = isoData(aberto.data_referencia)!;
      throw erro(409, 'MOVIMENTO_JA_ABERTO', `O movimento de ${formatDataBR(d)} está aberto: continue nele e feche quando todos estiverem conferidos.`, {
        movimento_id: aberto.id,
        data_referencia: d,
      });
    }
    const existente = await tx.movimentos.findUnique({ where: { data_referencia: dataDB(dataRef) } });
    if (existente) {
      throw erro(409, 'MOVIMENTO_JA_FECHADO', `O movimento de ${formatDataBR(dataRef)} já foi aberto e fechado hoje. Para lançar algo nele, reabra-o.`, {
        movimento_id: existente.id,
      });
    }
    let mov;
    try {
      mov = await tx.movimentos.create({
        data: { data_referencia: dataDB(dataRef), status: 'ABERTO', aberto_em: agora, aberto_por: usuarioId },
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw erro(409, 'MOVIMENTO_JA_ABERTO', 'Outro aparelho acabou de abrir o movimento.');
      throw e;
    }
    const lista = await veiculosDaLista(tx);
    if (lista.length) {
      await tx.movimento_veiculos.createMany({
        data: lista.map((v) => ({ movimento_id: mov.id, veiculo_id: v.id, situacao: 'PENDENTE' as const, na_lista: true })),
      });
    }
    await auditar(tx, { entidade: 'movimento', entidade_id: mov.id, acao: 'ABRIR', depois: { data_referencia: dataRef, veiculos: lista.length }, usuario_id: usuarioId });
    return mov;
  });
}

/** Campos obrigatórios em branco de um lançamento (veículo laranja, "falta concluir"). */
export function aConcluirDe(
  cfg: Config,
  v: { tipo: string; usa_roleta: boolean; usa_arla: boolean },
  a: { diesel_l: unknown; arla_l: unknown; odometro_km: number | null; foto_path: string; foto_bytes: number | null } | null | undefined,
  l: { roleta: unknown; roleta_nao_lida_motivo: string | null },
): string[] {
  if (!a) return [];
  return camposAConcluir(cfg, v, {
    diesel_l: num(a.diesel_l as never),
    arla_l: num(a.arla_l as never),
    odometro_km: a.odometro_km,
    roleta: num(l.roleta as never),
    roleta_nao_lida_motivo: l.roleta_nao_lida_motivo,
    sem_foto: a.foto_path === 'REMOVIDA' && !a.foto_bytes,
  });
}

export async function itensConferencia(tx: Tx, movimentoId: string) {
  const mov = await tx.movimentos.findUniqueOrThrow({ where: { id: movimentoId }, select: { data_referencia: true } });
  const cfg = doDia(await obterConfig(), mov);
  const [linhas, abast] = await Promise.all([
    tx.movimento_veiculos.findMany({
      where: { movimento_id: movimentoId },
      include: { veiculo: { select: { numero_ordem: true, usa_roleta: true, usa_arla: true, tipo: true } } },
    }),
    tx.abastecimentos.findMany({ where: { movimento_id: movimentoId } }),
  ]);
  const porVeiculo = new Map(abast.map((a) => [a.veiculo_id, a]));
  return linhas.map((l) => ({
    a_concluir: l.situacao === 'ABASTECIDO' ? aConcluirDe(cfg, l.veiculo, porVeiculo.get(l.veiculo_id), l) : [],
    veiculo_id: l.veiculo_id,
    numero_ordem: l.veiculo.numero_ordem,
    situacao: l.situacao,
    na_lista: l.na_lista,
    // o fechamento só cobra a leitura quando a roleta é obrigatória
    usa_roleta: exigeCampo(cfg, 'roleta', l.veiculo),
    roleta: num(l.roleta),
    roleta_nao_lida_motivo: l.roleta_nao_lida_motivo,
    ciencia_em: l.ciencia_em,
  }));
}

export async function fecharMovimento(movimentoId: string, usuarioId: string | null, automatico = false) {
  return prisma.$transaction(async (tx) => {
    const m = await exigirMovimentoAberto(tx, movimentoId);
    const v = verificarFechamento(await itensConferencia(tx, m.id));
    if (v.pendentes.length) {
      throw erro(409, 'PENDENTES_SEM_CONFERENCIA', `Ainda faltam ${v.pendentes.length} veículo(s) sem conferência.`, { pendentes: v.pendentes });
    }
    if (v.aConcluir.length) {
      const nums = v.aConcluir.map((i) => i.numero_ordem).join(', ');
      throw erro(409, 'LANCAMENTOS_A_CONCLUIR', `Falta concluir ${v.aConcluir.length} lançamento(s): ${nums}.`, { a_concluir: v.aConcluir });
    }
    if (v.leiturasFaltando.length) {
      throw erro(409, 'LEITURAS_FALTANDO', `Faltam leituras de roleta em ${v.leiturasFaltando.length} veículo(s).`, { leituras_faltando: v.leiturasFaltando });
    }
    const upd = await tx.movimentos.updateMany({
      where: { id: m.id, status: 'ABERTO' },
      data: { status: 'FECHADO', fechado_em: new Date(), fechado_por: usuarioId, fechado_automaticamente: automatico },
    });
    if (!upd.count) throw erro(409, 'MOVIMENTO_FECHADO', 'O movimento já foi fechado.');
    await auditar(tx, { entidade: 'movimento', entidade_id: m.id, acao: automatico ? 'FECHAR_AUTOMATICO' : 'FECHAR', usuario_id: usuarioId });
    return tx.movimentos.findUniqueOrThrow({ where: { id: m.id } });
  });
}

export async function reabrirMovimento(movimentoId: string, usuarioId: string, justificativa: string, admin = true) {
  const cfg = await obterConfig();
  return prisma.$transaction(async (tx) => {
    const m = await tx.movimentos.findUnique({ where: { id: movimentoId } });
    if (!m) throw erro(404, 'NAO_ENCONTRADO', 'Movimento não encontrado.');
    if (m.status === 'ABERTO') throw erro(409, 'MOVIMENTO_JA_ABERTO', 'O movimento já está aberto.');
    if (!admin) {
      if (!cfg.abastecedor_reabre_no_plantao) throw erro(403, 'SEM_PERMISSAO', 'Só o administrador pode reabrir o movimento.');
      // só quem iniciou ou fechou o movimento; os outros operadores pedem ao administrador
      if (m.aberto_por !== usuarioId && m.fechado_por !== usuarioId)
        throw erro(403, 'SEM_PERMISSAO', 'Só o operador que iniciou ou fechou este movimento (ou o administrador) pode reabrir.');
      // e só o último movimento, enquanto o próximo não foi aberto
      const depois = await tx.movimentos.findFirst({ where: { data_referencia: { gt: m.data_referencia } }, select: { data_referencia: true } });
      if (depois)
        throw erro(403, 'FORA_DO_PLANTAO', `O movimento de ${formatDataBR(isoData(depois.data_referencia))} já foi aberto depois deste. Peça ao administrador para reabrir o de ${formatDataBR(isoData(m.data_referencia))}.`);
    }
    const outro = await movimentoAberto(tx);
    if (outro) throw erro(409, 'ANTERIOR_ABERTO', `Feche o movimento de ${formatDataBR(isoData(outro.data_referencia))} antes de reabrir outro.`);
    try {
      await tx.movimentos.update({
        where: { id: m.id },
        data: { status: 'ABERTO', fechado_em: null, fechado_por: null, fechado_automaticamente: false },
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw erro(409, 'ANTERIOR_ABERTO', 'Já existe outro movimento aberto.');
      throw e;
    }
    await auditar(tx, {
      entidade: 'movimento',
      entidade_id: m.id,
      acao: 'REABRIR',
      antes: { fechado_em: m.fechado_em, fechado_por: m.fechado_por },
      justificativa,
      usuario_id: usuarioId,
    });
    return tx.movimentos.findUniqueOrThrow({ where: { id: m.id } });
  });
}

/**
 * Admin exclui um movimento inteiro (aberto ou fechado): marcações, lançamentos e fotos.
 * A leitura da roleta seguinte de cada veículo é recalculada contra a leitura de antes,
 * para os passageiros não ficarem errados. Tudo vai para a auditoria (com totais).
 */
/** Movimento aberto sem nenhum veículo preenchido (nada lançado, marcado ou lido). */
export async function movimentoVazio(tx: Tx, movimentoId: string) {
  const [lanc, marcados] = await Promise.all([
    tx.abastecimentos.count({ where: { movimento_id: movimentoId } }),
    tx.movimento_veiculos.count({ where: { movimento_id: movimentoId, OR: [{ situacao: { not: 'PENDENTE' } }, { roleta: { not: null } }] } }),
  ]);
  return lanc === 0 && marcados === 0;
}

/**
 * Cancelar (abortar) um movimento aberto por engano: só enquanto nenhum veículo foi preenchido.
 * Quem iniciou (ou o admin). Preenchido um veículo, o movimento tem que ser concluído.
 */
export async function cancelarMovimento(movimentoId: string, usuario: { id: string; perfil: string }) {
  return prisma.$transaction(async (tx) => {
    const m = await tx.movimentos.findUnique({ where: { id: movimentoId } });
    if (!m) throw erro(404, 'NAO_ENCONTRADO', 'Movimento não encontrado.');
    if (m.status !== 'ABERTO') throw erro(409, 'MOVIMENTO_FECHADO', 'Só dá para cancelar um movimento aberto.');
    if (usuario.perfil !== 'ADMIN' && m.aberto_por !== usuario.id)
      throw erro(403, 'SEM_PERMISSAO', 'Só quem iniciou o movimento (ou o administrador) pode cancelar.');
    if (!(await movimentoVazio(tx, m.id)))
      throw erro(409, 'MOVIMENTO_COM_DADOS', 'Já tem veículo preenchido neste movimento: ele não pode ser cancelado, conclua os que faltam e feche.');
    // reaberto depois de fechado também não se cancela (já foi concluído uma vez)
    const reaberto = await tx.auditoria.count({ where: { entidade: 'movimento', entidade_id: m.id, acao: 'REABRIR' } });
    if (reaberto) throw erro(409, 'MOVIMENTO_COM_DADOS', 'Este movimento já foi fechado e reaberto: não pode ser cancelado.');
    await tx.movimentos.delete({ where: { id: m.id } });
    const dataIso = isoData(m.data_referencia)!;
    await auditar(tx, {
      entidade: 'movimento',
      entidade_id: m.id,
      acao: 'CANCELAR',
      antes: { data_referencia: dataIso, aberto_por: m.aberto_por, aberto_em: m.aberto_em },
      usuario_id: usuario.id,
    });
    return { data_referencia: dataIso };
  });
}

export async function excluirMovimento(movimentoId: string, usuarioId: string, justificativa: string) {
  const cfg = await obterConfig();
  const fotos: string[] = [];
  const r = await prisma.$transaction(async (tx) => {
    const m = await tx.movimentos.findUnique({ where: { id: movimentoId } });
    if (!m) throw erro(404, 'NAO_ENCONTRADO', 'Movimento não encontrado.');
    const lancs = await tx.abastecimentos.findMany({ where: { movimento_id: m.id }, select: { foto_path: true, diesel_l: true, fotos_extras: true } });
    const linhas = await tx.movimento_veiculos.count({ where: { movimento_id: m.id } });
    const naoAbast = await tx.movimento_veiculos.count({ where: { movimento_id: m.id, situacao: 'NAO_ABASTECIDO' } });
    fotos.push(...lancs.flatMap((a) => [a.foto_path, ...caminhosFotosExtras(a.fotos_extras)]));
    await tx.movimentos.delete({ where: { id: m.id } }); // cascata: movimento_veiculos e abastecimentos
    const dataIso = isoData(m.data_referencia)!;
    const recalculadas = await recalcularLeiturasApos(tx, dataIso, cfg.roleta_salto_max);
    await auditar(tx, {
      entidade: 'movimento',
      entidade_id: m.id,
      acao: 'EXCLUIR',
      antes: {
        data_referencia: dataIso,
        status: m.status,
        aberto_por: m.aberto_por,
        aberto_em: m.aberto_em,
        fechado_por: m.fechado_por,
        fechado_em: m.fechado_em,
        veiculos: linhas,
        abastecimentos: lancs.length,
        nao_abastecidos: naoAbast,
        diesel_l: lancs.reduce((t, a) => t + Number(a.diesel_l), 0),
      },
      depois: { leituras_recalculadas: recalculadas },
      justificativa,
      usuario_id: usuarioId,
    });
    return { data_referencia: dataIso, abastecimentos: lancs.length, leituras_recalculadas: recalculadas };
  });
  for (const f of fotos) await apagarFoto(f);
  return r;
}

/** Para cada veículo, recalcula a primeira leitura de roleta depois de `dataIso` (a anterior pode ter mudado). */
async function recalcularLeiturasApos(tx: Tx, dataIso: string, saltoMax: number) {
  const depois = await tx.movimento_veiculos.findMany({
    where: { roleta: { not: null }, movimento: { data_referencia: { gt: dataDB(dataIso) } } },
    orderBy: { movimento: { data_referencia: 'asc' } },
    select: { id: true, veiculo_id: true, roleta: true, movimento: { select: { data_referencia: true } } },
  });
  const vistos = new Set<string>();
  let n = 0;
  for (const l of depois) {
    if (vistos.has(l.veiculo_id)) continue;
    vistos.add(l.veiculo_id);
    const data = isoData(l.movimento.data_referencia)!;
    const ant = await leituraAnterior(tx, l.veiculo_id, data);
    const c = calcularLeitura({ roleta: Number(l.roleta), anterior: ant, movimentosEntre: ant?.movimentosEntre, saltoMax, confirma: true });
    await tx.movimento_veiculos.update({
      where: { id: l.id },
      data: {
        roleta_anterior: c.roleta_anterior === null ? null : BigInt(c.roleta_anterior),
        passageiros: c.passageiros,
        movimentos_acumulados: c.movimentos_acumulados,
        roleta_flags: c.flags,
      },
    });
    n++;
  }
  return n;
}

// ------------------------------------------------------------------ NÃO ABASTECIDO (RN-09)

export function textoCiencia(numero: string) {
  return `Estou ciente de que o ${numero} não foi abastecido neste movimento`;
}
export function textoCienciaLote(n: number) {
  return `Estou ciente de que estes ${n} veículos não foram abastecidos neste movimento`;
}

async function motivoValido(tx: Tx, motivoId: string | null | undefined) {
  if (!motivoId) throw erro(400, 'VALIDACAO', 'Escolha o motivo.');
  const m = await tx.motivos_nao_abastecimento.findUnique({ where: { id: motivoId } });
  if (!m || !m.ativo || m.sistema) throw erro(400, 'VALIDACAO', 'Motivo inválido.');
  return m;
}

export async function marcarNaoAbastecido(
  movimentoId: string,
  veiculoId: string,
  usuarioId: string,
  d: DadosLeitura & { motivo_id?: string | null; ciencia?: boolean; observacao?: string | null },
) {
  const cfgBase = await obterConfig();
  return prisma.$transaction(async (tx) => {
    const m = await exigirMovimentoAberto(tx, movimentoId);
    const cfg = doDia(cfgBase, m);
    const linha = await tx.movimento_veiculos.findUnique({
      where: { movimento_id_veiculo_id: { movimento_id: m.id, veiculo_id: veiculoId } },
      include: { veiculo: true },
    });
    if (!linha) throw erro(404, 'VEICULO_FORA_DO_MOVIMENTO', 'Veículo não faz parte deste movimento.');
    if (linha.situacao !== 'PENDENTE') {
      throw erro(409, 'VEICULO_JA_CONFERIDO', `O ${linha.veiculo.numero_ordem} já foi conferido (${linha.situacao === 'ABASTECIDO' ? 'abastecido' : 'não abastecido'}).`);
    }
    const motivo = await motivoValido(tx, d.motivo_id);
    if (d.ciencia !== true) throw erro(422, 'CIENCIA_OBRIGATORIA', 'Confirme a ciência de que o veículo não foi abastecido.');
    const leitura = await processarLeitura(tx, linha.veiculo, isoData(m.data_referencia)!, d, usuarioId, cfg);
    const agora = new Date();
    const upd = await tx.movimento_veiculos.updateMany({
      where: { id: linha.id, situacao: 'PENDENTE' },
      data: {
        ...(leitura as Prisma.movimento_veiculosUncheckedUpdateManyInput),
        situacao: 'NAO_ABASTECIDO',
        motivo_id: motivo.id,
        observacao: d.observacao?.trim() || null,
        ciencia_por: usuarioId,
        ciencia_em: agora,
        ciencia_texto: textoCiencia(linha.veiculo.numero_ordem),
        lote_id: null,
        atualizado_por: usuarioId,
      },
    });
    if (!upd.count) throw erro(409, 'VEICULO_JA_CONFERIDO', `O ${linha.veiculo.numero_ordem} acabou de ser conferido por outro aparelho.`);
    await auditar(tx, {
      entidade: 'movimento_veiculo',
      entidade_id: linha.id,
      acao: 'MARCAR_NAO_ABASTECIDO',
      depois: { numero_ordem: linha.veiculo.numero_ordem, motivo: motivo.descricao, observacao: d.observacao, roleta: d.roleta, roleta_nao_lida_motivo: d.roleta_nao_lida_motivo },
      usuario_id: usuarioId,
    });
    return { ok: true, ciencia_em: agora };
  });
}

export async function desfazerMarcacao(movimentoId: string, veiculoId: string, usuario: { id: string; perfil: string }) {
  const cfg = await obterConfig();
  return prisma.$transaction(async (tx) => {
    const m = await exigirMovimentoAberto(tx, movimentoId);
    const linha = await tx.movimento_veiculos.findUnique({
      where: { movimento_id_veiculo_id: { movimento_id: m.id, veiculo_id: veiculoId } },
      include: { veiculo: true, motivo: true },
    });
    if (!linha) throw erro(404, 'VEICULO_FORA_DO_MOVIMENTO', 'Veículo não faz parte deste movimento.');
    if (linha.situacao !== 'NAO_ABASTECIDO') throw erro(409, 'CONFLITO', 'Só dá para desfazer uma marcação de NÃO ABASTECIDO.');
    if (usuario.perfil !== 'ADMIN') {
      if (linha.ciencia_por !== usuario.id) throw erro(403, 'SEM_PERMISSAO', 'Você só pode desfazer as suas marcações.');
      const min = (Date.now() - (linha.ciencia_em?.getTime() ?? 0)) / 60_000;
      if (min > cfg.janela_correcao_min && !(await noPlantaoAtual(m))) {
        throw erro(403, 'JANELA_CORRECAO_EXPIRADA', `Passaram mais de ${cfg.janela_correcao_min} min. Peça ao administrador.`);
      }
    }
    await tx.movimento_veiculos.update({
      where: { id: linha.id },
      data: {
        situacao: linha.na_lista ? 'PENDENTE' : 'PENDENTE',
        motivo_id: null,
        observacao: null,
        ciencia_por: null,
        ciencia_em: null,
        ciencia_texto: null,
        lote_id: null,
        atualizado_por: usuario.id,
      },
    });
    await auditar(tx, {
      entidade: 'movimento_veiculo',
      entidade_id: linha.id,
      acao: 'DESFAZER_NAO_ABASTECIDO',
      antes: { numero_ordem: linha.veiculo.numero_ordem, motivo: linha.motivo?.descricao, ciencia_por: linha.ciencia_por, ciencia_em: linha.ciencia_em, lote_id: linha.lote_id },
      usuario_id: usuario.id,
    });
    return { ok: true };
  });
}

export async function marcarLote(
  movimentoId: string,
  usuarioId: string,
  d: { itens: { veiculo_id: string; roleta?: number | null }[]; motivo_id?: string | null; ciencia?: boolean; observacao?: string | null },
) {
  const cfgBase = await obterConfig();
  return prisma.$transaction(async (tx) => {
    const m = await exigirMovimentoAberto(tx, movimentoId);
    const cfg = doDia(cfgBase, m);
    const motivo = await motivoValido(tx, d.motivo_id);
    const ids = [...new Set(d.itens.map((i) => i.veiculo_id))];
    const linhas = await tx.movimento_veiculos.findMany({
      where: { movimento_id: m.id, veiculo_id: { in: ids } },
      include: { veiculo: true },
    });
    const porVeiculo = new Map(linhas.map((l) => [l.veiculo_id, l]));
    // roleta obrigatória (se configurada assim) em todos os itens: um faltando recusa o lote inteiro
    const faltando = d.itens
      .filter((i) => {
        const l = porVeiculo.get(i.veiculo_id);
        return l && l.situacao === 'PENDENTE' && exigeCampo(cfg, 'roleta', l.veiculo) && (i.roleta === null || i.roleta === undefined);
      })
      .map((i) => ({ veiculo_id: i.veiculo_id, numero_ordem: porVeiculo.get(i.veiculo_id)!.veiculo.numero_ordem }));
    if (faltando.length) {
      throw erro(422, 'ROLETA_OBRIGATORIA', `Falta a roleta de ${faltando.map((f) => f.numero_ordem).join(', ')}.`, { faltando });
    }
    if (d.ciencia !== true) throw erro(422, 'CIENCIA_OBRIGATORIA', 'Confirme a ciência de que os veículos não foram abastecidos.');

    const loteId = randomUUID();
    const agora = new Date();
    const dataRef = isoData(m.data_referencia)!;
    const marcados: { veiculo_id: string; numero_ordem: string }[] = [];
    const ignorados: { veiculo_id: string; numero_ordem?: string; motivo: string; mensagem?: string }[] = [];
    const texto = textoCienciaLote(d.itens.length);
    for (const item of d.itens) {
      const l = porVeiculo.get(item.veiculo_id);
      if (!l) {
        ignorados.push({ veiculo_id: item.veiculo_id, motivo: 'FORA_DO_MOVIMENTO' });
        continue;
      }
      if (l.situacao !== 'PENDENTE') {
        ignorados.push({ veiculo_id: item.veiculo_id, numero_ordem: l.veiculo.numero_ordem, motivo: 'JA_CONFERIDO' });
        continue;
      }
      let leitura;
      try {
        // no lote não existe confirmação: leitura menor ou salto → marcar sozinho
        leitura = await processarLeitura(tx, l.veiculo, dataRef, { roleta: item.roleta, confirma_leitura: false }, usuarioId, cfg);
      } catch (e) {
        ignorados.push({ veiculo_id: item.veiculo_id, numero_ordem: l.veiculo.numero_ordem, motivo: 'MARCAR_SOZINHO', mensagem: (e as Error).message });
        continue;
      }
      const upd = await tx.movimento_veiculos.updateMany({
        where: { id: l.id, situacao: 'PENDENTE' },
        data: {
          ...(leitura as Prisma.movimento_veiculosUncheckedUpdateManyInput),
          situacao: 'NAO_ABASTECIDO',
          motivo_id: motivo.id,
          observacao: d.observacao?.trim() || null,
          ciencia_por: usuarioId,
          ciencia_em: agora,
          ciencia_texto: texto,
          lote_id: loteId,
          atualizado_por: usuarioId,
        },
      });
      if (!upd.count) {
        ignorados.push({ veiculo_id: item.veiculo_id, numero_ordem: l.veiculo.numero_ordem, motivo: 'JA_CONFERIDO' });
        continue;
      }
      marcados.push({ veiculo_id: item.veiculo_id, numero_ordem: l.veiculo.numero_ordem });
    }
    if (marcados.length) {
      await auditar(tx, {
        entidade: 'lote',
        entidade_id: loteId,
        acao: 'MARCAR_NAO_ABASTECIDO_LOTE',
        depois: { motivo: motivo.descricao, marcados: marcados.map((x) => x.numero_ordem), ignorados },
        usuario_id: usuarioId,
      });
    }
    return { lote_id: loteId, marcados, ignorados };
  });
}

// ------------------------------------------------------------------ RN-02: lista acompanha cadastro

export async function sincronizarVeiculoNoMovimento(tx: Tx, veiculo: { id: string; ativo: boolean; controla_pendencia: boolean }) {
  const m = await movimentoAberto(tx);
  if (!m) return;
  const linha = await tx.movimento_veiculos.findUnique({
    where: { movimento_id_veiculo_id: { movimento_id: m.id, veiculo_id: veiculo.id } },
  });
  const deveEstar = veiculo.ativo && veiculo.controla_pendencia;
  if (deveEstar && !linha) {
    await tx.movimento_veiculos.create({ data: { movimento_id: m.id, veiculo_id: veiculo.id, situacao: 'PENDENTE', na_lista: true } });
  } else if (deveEstar && linha && !linha.na_lista) {
    await tx.movimento_veiculos.update({ where: { id: linha.id }, data: { na_lista: true } });
  } else if (!deveEstar && linha && linha.situacao === 'PENDENTE') {
    await tx.movimento_veiculos.delete({ where: { id: linha.id } });
  } else if (!deveEstar && linha && linha.na_lista) {
    await tx.movimento_veiculos.update({ where: { id: linha.id }, data: { na_lista: false } });
  }
}

// ------------------------------------------------------------------ quadro da frota

export async function ultimasLeituras(antesDe: string): Promise<Map<string, { roleta: number; data: string }>> {
  const rows = await prisma.$queryRaw<{ veiculo_id: string; roleta: bigint; data_referencia: Date }[]>`
    SELECT DISTINCT ON (mv.veiculo_id) mv.veiculo_id, mv.roleta, m.data_referencia
    FROM movimento_veiculos mv JOIN movimentos m ON m.id = mv.movimento_id
    WHERE mv.roleta IS NOT NULL AND m.data_referencia < ${dataDB(antesDe)}
    ORDER BY mv.veiculo_id, m.data_referencia DESC`;
  return new Map(rows.map((r) => [r.veiculo_id, { roleta: Number(r.roleta), data: isoData(r.data_referencia)! }]));
}

export async function ultimosAbastecimentos(): Promise<Map<string, Date>> {
  const rows = await prisma.$queryRaw<{ veiculo_id: string; ultimo: Date }[]>`
    SELECT veiculo_id, max(registrado_em) AS ultimo FROM abastecimentos GROUP BY veiculo_id`;
  return new Map(rows.map((r) => [r.veiculo_id, r.ultimo]));
}

export async function montarQuadro(movimentoId: string, usuarioId: string | null) {
  const m = await prisma.movimentos.findUniqueOrThrow({ where: { id: movimentoId } });
  const cfg = doDia(await obterConfig(), m);
  const dataRef = isoData(m.data_referencia)!;
  const aberto = m.status === 'ABERTO';
  const [linhas, abast, leituras] = await Promise.all([
    prisma.movimento_veiculos.findMany({
      where: { movimento_id: m.id },
      include: {
        veiculo: true,
        motivo: { select: { descricao: true } },
        cientista: { select: { nome: true } },
      },
    }),
    prisma.abastecimentos.findMany({
      where: { movimento_id: m.id },
      include: { usuario: { select: { nome: true } } },
    }),
    ultimasLeituras(dataRef),
  ]);
  const porVeiculo = new Map(abast.map((a) => [a.veiculo_id, a]));
  // rodízio: o que cada veículo deve hoje; some do quadro quando o lançamento deste movimento já respondeu
  const rod = aberto ? await rodizioDoMovimento(cfg, dataRef) : new Map<string, RodizioVeiculo>();
  const rodizioDe = (veiculoId: string) => {
    const r = rod.get(veiculoId);
    if (!r) return null;
    const a = porVeiculo.get(veiculoId);
    const feitos = a ? new Set([...Object.keys((a.extras ?? {}) as object), ...Object.keys(lerFotosExtras(a.fotos_extras))]) : new Set<string>();
    const devidos = Object.fromEntries(Object.entries(r.devidos).filter(([id]) => !feitos.has(id)));
    return Object.keys(devidos).length ? { devidos, slots: r.slots } : null;
  };
  const rotulos = calcularRotulos(
    linhas.map((l) => ({ id: l.veiculo_id, numero_ordem: l.veiculo.numero_ordem, tipo: l.veiculo.tipo })),
    cfg.aparencia.quadro_rotulo === 'completo' ? 'completo' : 'sufixo',
    cfg.aparencia.quadro_digitos_rotulo,
  );
  const itens = ordenarNumero(
    linhas.map((l) => {
      const a = porVeiculo.get(l.veiculo_id);
      const v = l.veiculo;
      const r = rotulos.get(l.veiculo_id)!;
      const ult = leituras.get(l.veiculo_id) ?? null;
      return {
        veiculo_id: v.id,
        numero_ordem: v.numero_ordem,
        rotulo: r.rotulo,
        rotulo_completo: r.completo,
        tipo: v.tipo,
        modelo: v.modelo,
        placa: v.placa,
        tanque_diesel_l: num(v.tanque_diesel_l),
        tanque_arla_l: num(v.tanque_arla_l),
        usa_roleta: pedeCampo(cfg, 'roleta', v),
        usa_arla: pedeCampo(cfg, 'arla', v),
        a_concluir: aberto && l.situacao === 'ABASTECIDO' ? aConcluirDe(cfg, v, a, l) : [],
        diario_obrigatorio: v.abastecimento_diario_obrigatorio,
        na_lista: l.na_lista,
        situacao: l.situacao,
        hora: a?.registrado_em ?? l.ciencia_em ?? null,
        abastecimento_id: a?.id ?? null,
        abastecedor: a?.usuario.nome ?? null,
        abastecedor_id: a?.usuario_id ?? null,
        registrado_em: a?.registrado_em ?? null,
        diesel_l: num(a?.diesel_l),
        arla_l: num(a?.arla_l),
        flags: [...(a?.flags ?? []), ...l.roleta_flags],
        motivo: l.motivo?.descricao ?? null,
        motivo_id: l.motivo_id,
        observacao: l.observacao,
        ciencia_por: l.ciencia_por,
        ciencia_por_nome: l.cientista?.nome ?? null,
        ciencia_em: l.ciencia_em,
        ciencia_texto: l.ciencia_texto,
        lote_id: l.lote_id,
        roleta: num(l.roleta),
        roleta_nao_lida_motivo: l.roleta_nao_lida_motivo,
        passageiros: l.passageiros,
        movimentos_acumulados: l.movimentos_acumulados,
        ultima_roleta: ult?.roleta ?? null,
        ultima_roleta_data: ult?.data ?? null,
        rodizio: rodizioDe(l.veiculo_id),
      };
    }),
  );
  const lista = itens.filter((i) => i.na_lista);
  const resumo = {
    total: lista.length,
    abastecidos: lista.filter((i) => i.situacao === 'ABASTECIDO').length,
    nao_abastecidos: lista.filter((i) => i.situacao === 'NAO_ABASTECIDO').length,
    pendentes: lista.filter((i) => i.situacao === 'PENDENTE').length,
    a_concluir: itens.filter((i) => i.a_concluir.length > 0).length,
    meus: usuarioId ? abast.filter((a) => a.usuario_id === usuarioId).length : 0,
    fora_da_lista: itens.length - lista.length,
    diarios_pendentes: lista.filter((i) => i.diario_obrigatorio && i.situacao === 'PENDENTE').map((i) => i.numero_ordem),
  };
  return { itens, resumo };
}

export async function resumoMovimento(m: { id: string } | null) {
  if (!m) return null;
  const mov = await prisma.movimentos.findUnique({
    where: { id: m.id },
    include: { abridor: { select: { nome: true } }, fechador: { select: { nome: true } } },
  });
  if (!mov) return null;
  const grupos = await prisma.movimento_veiculos.groupBy({
    by: ['situacao'],
    where: { movimento_id: mov.id, na_lista: true },
    _count: { _all: true },
  });
  const c = (s: string) => grupos.find((g) => g.situacao === s)?._count._all ?? 0;
  return {
    id: mov.id,
    data_referencia: isoData(mov.data_referencia)!,
    status: mov.status,
    aberto_em: mov.aberto_em,
    aberto_por_nome: mov.abridor.nome,
    fechado_em: mov.fechado_em,
    fechado_por_nome: mov.fechador?.nome ?? (mov.fechado_automaticamente ? 'Fechamento automático' : null),
    fechado_automaticamente: mov.fechado_automaticamente,
    abastecidos: c('ABASTECIDO'),
    nao_abastecidos: c('NAO_ABASTECIDO'),
    pendentes: c('PENDENTE'),
    total: c('ABASTECIDO') + c('NAO_ABASTECIDO') + c('PENDENTE'),
  };
}

/**
 * Movimentos fechados (aba Movimentos). `pode_reabrir`: o usuário pode reabrir este (regra do reabrirMovimento):
 * admin, qualquer um sem outro aberto; abastecedor, o último, se ele iniciou ou fechou e a opção estiver ligada.
 */
export async function movimentosFechados(usuario: { id: string; perfil: string }, limite = 60) {
  const cfg = await obterConfig();
  const aberto = await movimentoAberto();
  const lista = await prisma.movimentos.findMany({ where: { status: 'FECHADO' }, orderBy: { data_referencia: 'desc' }, take: limite });
  const maisNovo = await prisma.movimentos.findFirst({ orderBy: { data_referencia: 'desc' }, select: { id: true } });
  return Promise.all(
    lista.map(async (m) => {
      const r = (await resumoMovimento(m))!;
      const meu = m.aberto_por === usuario.id || m.fechado_por === usuario.id;
      const pode = !aberto && (usuario.perfil === 'ADMIN' || (cfg.abastecedor_reabre_no_plantao && meu && maisNovo?.id === m.id));
      return { ...r, meu, pode_reabrir: pode };
    }),
  );
}

/** Estado da tela T09: aberto, fechado ou sem movimento. */
export async function estadoAtual(usuarioId: string | null) {
  const dataRef = hojeLocal();
  const aberto = await movimentoAberto();
  // o Painel mostra só o movimento ABERTO; fechado, ele vai para a aba Movimentos e o Painel volta a "Iniciar"
  const movimento = await resumoMovimento(aberto);
  const deHoje = aberto ? null : await prisma.movimentos.findUnique({ where: { data_referencia: dataDB(dataRef) }, include: { fechador: { select: { nome: true } } } });
  const ultimoAnterior = await prisma.movimentos.findFirst({
    where: { data_referencia: { lt: dataDB(movimento?.data_referencia ?? somarDias(dataRef, 1)) } },
    orderBy: { data_referencia: 'desc' },
  });
  const ultimo = await resumoMovimento(ultimoAnterior);
  let quadro = null;
  if (movimento) quadro = await montarQuadro(movimento.id, usuarioId);
  else {
    // prévia do quadro todo cinza
    const cfg = await obterConfig();
    const vs = ordenarNumero(
      await prisma.veiculos.findMany({
        where: { ativo: true, controla_pendencia: true },
        select: { id: true, numero_ordem: true, tipo: true, abastecimento_diario_obrigatorio: true },
      }),
    );
    const rot = calcularRotulos(vs.map((v) => ({ id: v.id, numero_ordem: v.numero_ordem, tipo: v.tipo })), cfg.aparencia.quadro_rotulo === 'completo' ? 'completo' : 'sufixo', cfg.aparencia.quadro_digitos_rotulo);
    quadro = {
      itens: vs.map((v) => ({
        veiculo_id: v.id,
        numero_ordem: v.numero_ordem,
        rotulo: rot.get(v.id)!.rotulo,
        rotulo_completo: rot.get(v.id)!.completo,
        tipo: v.tipo,
        situacao: 'PENDENTE' as const,
        na_lista: true,
        diario_obrigatorio: v.abastecimento_diario_obrigatorio,
      })),
      resumo: { total: vs.length, abastecidos: 0, nao_abastecidos: 0, pendentes: vs.length, a_concluir: 0, meus: 0, fora_da_lista: 0, diarios_pendentes: [] as string[] },
    };
  }
  return {
    agora: new Date(),
    data_referencia_atual: dataRef,
    movimento: movimento ? { ...movimento, atrasado: estaAtrasado(movimento) } : null,
    // pode iniciar o de hoje se nenhum estiver aberto e o de hoje ainda não existir (um movimento por data)
    pode_abrir: !aberto && !deHoje,
    /** o movimento de hoje já foi feito (fechado): o próximo só amanhã, ou reabrindo este */
    hoje_feito: deHoje ? { id: deHoje.id, fechado_por_nome: deHoje.fechador?.nome ?? null, fechado_em: deHoje.fechado_em } : null,
    // aberto por engano: quem iniciou pode cancelar enquanto nenhum veículo foi preenchido
    pode_cancelar:
      !!aberto && !!usuarioId && aberto.aberto_por === usuarioId && (await movimentoVazio(prisma, aberto.id)) &&
      !(await prisma.auditoria.count({ where: { entidade: 'movimento', entidade_id: aberto.id, acao: 'REABRIR' } })),
    // o abastecedor corrige/desfaz os próprios registros sem limite de minutos enquanto o movimento estiver aberto
    corrige_no_plantao: !!movimento && movimento.status === 'ABERTO' && (await obterConfig()).abastecedor_corrige_no_plantao,
    ultimo,
    quadro,
    hora_texto: formatHoraBR(new Date(), fuso()),
  };
}
