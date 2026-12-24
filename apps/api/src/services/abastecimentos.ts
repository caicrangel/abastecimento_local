import type { Prisma } from '@prisma/client';
import { arred1, CAMPOS_SISTEMA, camposSistemaComFoto, chaveFotoSistema, validarFotosSistema, type CampoSistemaId, camposDoVeiculo, campoConferido, naoFicaPendente, pedeFotoAgora, pedeFotoExtra, validarFotosExtras, diaDaSemana, camposParaLancar, comCamposEfetivos, exigeCampo, pedeCampo, formatHoraBR, validarExtras, validarVolumes, FLAGS, type CampoExtra, type ValoresExtras } from '@cbh/shared';
import { cfgDoVeiculo } from './rodizio';
import { prisma } from '../db';
import { auditar } from '../lib/auditoria';
import { obterConfig } from '../lib/config';
import { AppError, erro, isUniqueViolation } from '../lib/erros';
import { apagarFoto, lerFotosExtras, salvarFoto, type FotosExtras } from '../lib/fotos';
import { isoData, num } from '../lib/util';
import { aConcluirDe, doDia, exigirMovimentoAberto, fuso, noPlantaoAtual, processarLeitura, type DadosLeitura } from './movimentos';

export interface EntradaLancamento extends DadosLeitura {
  client_uuid: string;
  veiculo_id: string;
  diesel_l?: number | null;
  arla_l?: number | null;
  extras?: string | Record<string, unknown> | null;
  odometro_km?: number | null;
  registrado_em_aparelho?: string | null;
}

export async function serializarAbastecimento(id: string) {
  const a = await prisma.abastecimentos.findUniqueOrThrow({
    where: { id },
    include: {
      veiculo: true,
      usuario: { select: { id: true, nome: true } },
      movimento: { select: { id: true, data_referencia: true, status: true } },
    },
  });
  const mv = await prisma.movimento_veiculos.findUnique({
    where: { movimento_id_veiculo_id: { movimento_id: a.movimento_id, veiculo_id: a.veiculo_id } },
  });
  const cfg = doDia(await obterConfig(), a.movimento);
  // rodízio: o que este lançamento pede (dia do veículo, atrasado ou já respondido)
  const { rodizio } = await cfgDoVeiculo(cfg, isoData(a.movimento.data_referencia)!, a.veiculo_id, respondidosDe(a));
  return {
    id: a.id,
    client_uuid: a.client_uuid,
    movimento_id: a.movimento_id,
    data_referencia: isoData(a.movimento.data_referencia),
    movimento_status: a.movimento.status,
    veiculo_id: a.veiculo_id,
    numero_ordem: a.veiculo.numero_ordem,
    tipo: a.veiculo.tipo,
    modelo: a.veiculo.modelo,
    tanque_diesel_l: num(a.veiculo.tanque_diesel_l),
    tanque_arla_l: num(a.veiculo.tanque_arla_l),
    // o que o app pede hoje para o veículo; mostra também o que já foi gravado antes de alguma mudança na configuração
    usa_roleta: pedeCampo(cfg, 'roleta', a.veiculo) || mv?.roleta != null || !!mv?.roleta_nao_lida_motivo,
    usa_arla: pedeCampo(cfg, 'arla', a.veiculo) || a.arla_l !== null,
    pede_km: pedeCampo(cfg, 'km', a.veiculo) || a.odometro_km !== null,
    usa_diesel: pedeCampo(cfg, 'diesel', a.veiculo) || a.diesel_l !== null,
    usuario_id: a.usuario_id,
    abastecedor: a.usuario.nome,
    arla_l: num(a.arla_l),
    diesel_l: num(a.diesel_l),
    odometro_km: a.odometro_km,
    tem_foto: a.foto_path !== 'REMOVIDA',
    /** campos extras com foto ainda disponível */
    fotos_extras: Object.entries(lerFotosExtras(a.fotos_extras)).filter(([, f]) => f.path !== 'REMOVIDA').map(([k]) => k),
    foto_bytes: a.foto_bytes,
    registrado_em: a.registrado_em,
    registrado_em_aparelho: a.registrado_em_aparelho,
    flags: [...a.flags, ...(mv?.roleta_flags ?? [])],
    justificativa: a.justificativa,
    extras: (a.extras ?? {}) as ValoresExtras,
    roleta: num(mv?.roleta),
    roleta_anterior: num(mv?.roleta_anterior),
    passageiros: mv?.passageiros ?? null,
    movimentos_acumulados: mv?.movimentos_acumulados ?? null,
    roleta_nao_lida_motivo: mv?.roleta_nao_lida_motivo ?? null,
    a_concluir: mv && a.movimento.status === 'ABERTO' ? aConcluirDe(cfg, a.veiculo, a, mv) : [],
    rodizio,
  };
}

/** Campos criados que o lançamento já respondeu (valor ou foto). */
function respondidosDe(a: { extras: unknown; fotos_extras: unknown }) {
  return [...Object.keys((a.extras ?? {}) as object), ...Object.keys(lerFotosExtras(a.fotos_extras))];
}

async function mensagemJaLancado(movimentoId: string, veiculoId: string) {
  const a = await prisma.abastecimentos.findUnique({
    where: { movimento_id_veiculo_id: { movimento_id: movimentoId, veiculo_id: veiculoId } },
    include: { usuario: { select: { nome: true } }, veiculo: { select: { numero_ordem: true } } },
  });
  if (!a) return erro(409, 'VEICULO_JA_LANCADO', 'Veículo já lançado por outro aparelho.');
  return erro(409, 'VEICULO_JA_LANCADO', `Veículo ${a.veiculo.numero_ordem} já lançado por ${a.usuario.nome} às ${formatHoraBR(a.registrado_em, fuso())}`, {
    abastecedor: a.usuario.nome,
    registrado_em: a.registrado_em,
  });
}

/** RN-05..RN-08, RN-15: grava o lançamento. Idempotente pelo client_uuid. */
export async function lancar(usuarioId: string, e: EntradaLancamento, foto: { buffer: Buffer } | null, fotosExtras: Record<string, Buffer> = {}) {
  const existente = await prisma.abastecimentos.findUnique({ where: { client_uuid: e.client_uuid } });
  if (existente) return { criado: false, dados: await serializarAbastecimento(existente.id) };

  // campos "pode concluir depois" aceitam ficar em branco agora (o veículo fica laranja até completar)
  const m = await exigirMovimentoAberto(prisma);
  // campos de outros dias da semana ficam desligados; vale o dia do movimento
  // rodízio: campos que não são do dia do veículo (nem atrasados) ficam desligados
  const { cfg: cfgBase } = await cfgDoVeiculo(doDia(await obterConfig(), m), isoData(m.data_referencia)!, e.veiculo_id);
  const cfg = { ...cfgBase, campos_sistema: camposParaLancar(cfgBase.campos_sistema) };
  const cadastro = await prisma.veiculos.findUnique({ where: { id: e.veiculo_id } });
  if (!cadastro || !cadastro.ativo) throw erro(404, 'NAO_ENCONTRADO', 'Veículo não encontrado ou inativo.');
  // roleta e ARLA: o que a configuração dos campos pede para este veículo
  const veiculo = comCamposEfetivos(cfg, cadastro);
  const linha = await prisma.movimento_veiculos.findUnique({
    where: { movimento_id_veiculo_id: { movimento_id: m.id, veiculo_id: veiculo.id } },
  });
  if (linha?.situacao === 'ABASTECIDO') throw await mensagemJaLancado(m.id, veiculo.id);

  const pedeDiesel = pedeCampo(cfg, 'diesel', veiculo);
  const vol = validarVolumes({
    diesel: e.diesel_l ?? null,
    usaDiesel: pedeDiesel,
    dieselOpcional: !cfg.campos_sistema.diesel.obrigatorio,
    arla: e.arla_l ?? null,
    usaArla: veiculo.usa_arla,
    arlaOpcional: !cfg.campos_sistema.arla.obrigatorio,
    tanqueDiesel: Number(veiculo.tanque_diesel_l),
    tanqueArla: num(veiculo.tanque_arla_l),
    dieselAltoPct: cfg.diesel_alto_pct,
  });
  if (Object.keys(vol.erros).length) {
    throw erro(400, 'VALIDACAO', Object.values(vol.erros)[0], { campos: vol.erros });
  }
  const rotFoto = cfg.campos_sistema.foto.rotulo;
  if (!foto && exigeCampo(cfg, 'foto', veiculo)) throw erro(400, 'VALIDACAO', `${rotFoto}: obrigatória.`, { campos: { foto: `Tire a ${rotFoto.toLowerCase()}.` } });
  const pedeKm = pedeCampo(cfg, 'km', veiculo);
  if (pedeKm && cfg.campos_sistema.km.obrigatorio && (e.odometro_km === null || e.odometro_km === undefined)) {
    throw erro(400, 'VALIDACAO', `Informe ${cfg.campos_sistema.km.rotulo}.`, { campos: { km: `Informe ${cfg.campos_sistema.km.rotulo}.` } });
  }
  // campos extras pedidos só em alguns dias da semana: vale o dia do movimento
  const diaMov = diaDaSemana(isoData(m.data_referencia)!);
  const extras = checarExtras(cfg.campos_extras, veiculo.tipo, e.extras, diaMov);
  // campos que pedem foto (tipo "Só foto" ou "Exigir foto"); fotos de campos que não pedem são ignoradas
  const comFoto = camposDoVeiculo(cfg.campos_extras, veiculo.tipo, diaMov).filter((c) => pedeFotoAgora(c, extras[c.id])).map((c) => c.id);
  const errosFoto = validarFotosExtras(cfg.campos_extras, veiculo.tipo, extras, (id) => !!fotosExtras[id], diaMov);
  if (Object.keys(errosFoto).length) {
    throw erro(400, 'VALIDACAO', Object.values(errosFoto)[0], { campos: Object.fromEntries(Object.entries(errosFoto).map(([k, v]) => [`extra_${k}`, v])) });
  }
  // fotos de contraprova dos campos do sistema ("Exigir foto"): cobradas quando o valor foi informado
  const comFotoSis = camposSistemaComFoto(cfg, veiculo).map(chaveFotoSistema);
  const errosFotoSis = validarFotosSistema(cfg, veiculo, e, (k) => !!fotosExtras[k]);
  if (Object.keys(errosFotoSis).length) throw erro(400, 'VALIDACAO', Object.values(errosFotoSis)[0], { campos: errosFotoSis });

  const dataRef = isoData(m.data_referencia)!;
  // valida a leitura antes de gravar a foto
  const leituraPrevia = await processarLeitura(prisma, veiculo, dataRef, e, usuarioId, cfg);
  void leituraPrevia;

  const salvo = foto ? await salvarFoto(foto.buffer, veiculo.numero_ordem) : { rel: 'REMOVIDA', bytes: 0 };
  const salvosExtras: FotosExtras = {};
  try {
    for (const id of [...comFoto, ...comFotoSis]) {
      if (!fotosExtras[id]) continue;
      const f = await salvarFoto(fotosExtras[id], veiculo.numero_ordem);
      salvosExtras[id] = { path: f.rel, bytes: f.bytes };
    }
  } catch (err) {
    await apagarFoto(salvo.rel);
    for (const f of Object.values(salvosExtras)) await apagarFoto(f.path);
    throw err;
  }
  try {
    const id = await prisma.$transaction(async (tx) => {
      const mv = await tx.movimento_veiculos.findUnique({
        where: { movimento_id_veiculo_id: { movimento_id: m.id, veiculo_id: veiculo.id } },
        include: { motivo: true },
      });
      if (mv?.situacao === 'ABASTECIDO') throw await mensagemJaLancado(m.id, veiculo.id);
      const leitura = await processarLeitura(tx, veiculo, dataRef, e, usuarioId, cfg);
      const a = await tx.abastecimentos.create({
        data: {
          client_uuid: e.client_uuid,
          movimento_id: m.id,
          veiculo_id: veiculo.id,
          usuario_id: usuarioId,
          diesel_l: pedeDiesel && e.diesel_l !== null && e.diesel_l !== undefined ? arred1(e.diesel_l) : null,
          arla_l: veiculo.usa_arla && e.arla_l !== null && e.arla_l !== undefined ? arred1(e.arla_l) : null,
          odometro_km: pedeKm ? e.odometro_km ?? null : null,
          foto_path: salvo.rel,
          foto_bytes: salvo.bytes,
          registrado_em_aparelho: e.registrado_em_aparelho ? new Date(e.registrado_em_aparelho) : null,
          flags: vol.flags,
          extras,
          fotos_extras: salvosExtras,
        },
      });
      const dadosMv = {
        ...leitura,
        situacao: 'ABASTECIDO' as const,
        motivo_id: null,
        observacao: null,
        ciencia_por: null,
        ciencia_em: null,
        ciencia_texto: null,
        lote_id: null,
        atualizado_por: usuarioId,
      };
      if (mv) {
        // "chegou depois": substitui a marcação NÃO ABASTECIDO e registra na auditoria
        if (mv.situacao === 'NAO_ABASTECIDO') {
          await auditar(tx, {
            entidade: 'movimento_veiculo',
            entidade_id: mv.id,
            acao: 'CHEGOU_DEPOIS',
            antes: { motivo: mv.motivo?.descricao, observacao: mv.observacao, ciencia_por: mv.ciencia_por, ciencia_em: mv.ciencia_em, ciencia_texto: mv.ciencia_texto, lote_id: mv.lote_id },
            depois: { abastecimento_id: a.id },
            usuario_id: usuarioId,
          });
        }
        if (mv.roleta !== null && leitura.roleta !== undefined && String(mv.roleta) !== String(leitura.roleta)) {
          await auditar(tx, {
            entidade: 'movimento_veiculo',
            entidade_id: mv.id,
            acao: 'ROLETA_ALTERADA',
            antes: { roleta: mv.roleta },
            depois: { roleta: leitura.roleta },
            usuario_id: usuarioId,
          });
        }
        await tx.movimento_veiculos.update({ where: { id: mv.id }, data: dadosMv as Prisma.movimento_veiculosUncheckedUpdateInput });
      } else {
        // fora da lista diária (máquina/equipamento): entra no movimento já abastecido
        await tx.movimento_veiculos.create({
          data: { ...(dadosMv as object), movimento_id: m.id, veiculo_id: veiculo.id, na_lista: false } as Prisma.movimento_veiculosUncheckedCreateInput,
        });
      }
      await auditar(tx, {
        entidade: 'abastecimento',
        entidade_id: a.id,
        acao: 'CRIAR',
        depois: { numero_ordem: veiculo.numero_ordem, diesel_l: e.diesel_l, arla_l: e.arla_l, roleta: e.roleta ?? null, flags: vol.flags, ...(Object.keys(extras).length ? { extras } : {}) },
        usuario_id: usuarioId,
      });
      return a.id;
    });
    return { criado: true, dados: await serializarAbastecimento(id), avisos: vol.avisos };
  } catch (err) {
    await apagarFoto(salvo.rel);
    for (const f of Object.values(salvosExtras)) await apagarFoto(f.path);
    if (isUniqueViolation(err)) {
      // reenvio simultâneo com o mesmo client_uuid → devolve o que já foi gravado
      const dup = await prisma.abastecimentos.findUnique({ where: { client_uuid: e.client_uuid } });
      if (dup) return { criado: false, dados: await serializarAbastecimento(dup.id) };
      throw await mensagemJaLancado(m.id, veiculo.id);
    }
    if (err instanceof AppError) throw err;
    throw err;
  }
}

export async function corrigir(
  id: string,
  usuario: { id: string; perfil: string },
  e: DadosLeitura & { diesel_l?: number | null; arla_l?: number | null; odometro_km?: number | null; extras?: Record<string, unknown> | null; justificativa?: string | null },
) {
  const cfgGeral = await obterConfig();
  return prisma.$transaction(async (tx) => {
    const bruto = await tx.abastecimentos.findUnique({ where: { id }, include: { veiculo: true, movimento: true } });
    if (!bruto) throw erro(404, 'NAO_ENCONTRADO', 'Lançamento não encontrado.');
    // vale o dia do movimento; os campos "pode concluir depois" continuam podendo ficar em branco (vira laranja)
    const { cfg: cfgBase } = await cfgDoVeiculo(doDia(cfgGeral, bruto.movimento), isoData(bruto.movimento.data_referencia)!, bruto.veiculo_id, respondidosDe(bruto), tx);
    const cfg = { ...cfgBase, campos_sistema: camposParaLancar(cfgBase.campos_sistema) };
    // vale o que o app pede hoje; o que já estava gravado (ex.: ARLA de antes de desligar o campo) é mantido
    const a = { ...bruto, veiculo: { ...comCamposEfetivos(cfg, bruto.veiculo) } };
    a.veiculo.usa_arla ||= bruto.arla_l !== null;
    await exigirPodeCorrigir(a, usuario, e.justificativa);
    const mv = await tx.movimento_veiculos.findUniqueOrThrow({
      where: { movimento_id_veiculo_id: { movimento_id: a.movimento_id, veiculo_id: a.veiculo_id } },
    });
    const diesel = e.diesel_l !== undefined ? e.diesel_l : num(a.diesel_l);
    const arla = e.arla_l !== undefined ? e.arla_l : num(a.arla_l);
    // campo desligado depois do lançamento: o valor já gravado continua valendo
    const usaDiesel = pedeCampo(cfg, 'diesel', a.veiculo) || a.diesel_l !== null;
    const vol = validarVolumes({
      diesel,
      usaDiesel,
      dieselOpcional: !cfg.campos_sistema.diesel.obrigatorio,
      arla,
      usaArla: a.veiculo.usa_arla,
      arlaOpcional: !cfg.campos_sistema.arla.obrigatorio,
      tanqueDiesel: Number(a.veiculo.tanque_diesel_l),
      tanqueArla: num(a.veiculo.tanque_arla_l),
      dieselAltoPct: cfg.diesel_alto_pct,
    });
    if (Object.keys(vol.erros).length) throw erro(400, 'VALIDACAO', Object.values(vol.erros)[0], { campos: vol.erros });

    const mudouLeitura =
      a.veiculo.usa_roleta &&
      ((e.roleta !== undefined && e.roleta !== null && String(e.roleta) !== String(mv.roleta)) ||
        (e.roleta_nao_lida_motivo !== undefined && e.roleta_nao_lida_motivo !== mv.roleta_nao_lida_motivo && !!e.roleta_nao_lida_motivo));
    let leitura: Prisma.movimento_veiculosUncheckedUpdateInput | null = null;
    if (mudouLeitura) {
      leitura = await processarLeitura(tx, a.veiculo, isoData(a.movimento.data_referencia)!, e, usuario.id, cfg);
    }
    const flags = [...new Set([...vol.flags, FLAGS.EDITADO])];
    // extras: só mexe se vieram; campos que não valem mais (desativados) são preservados
    const extrasAntes = (a.extras ?? {}) as ValoresExtras;
    const diaMov = diaDaSemana(isoData(a.movimento.data_referencia)!);
    const extras = e.extras !== undefined && e.extras !== null ? { ...limparDoVeiculo(cfg.campos_extras, a.veiculo.tipo, extrasAntes, diaMov), ...checarExtras(cfg.campos_extras, a.veiculo.tipo, e.extras, diaMov) } : extrasAntes;
    // "Não" que vira "Sim" na correção: vale a mesma prova pedida em conferir()
    for (const c of cfg.campos_extras) {
      if (naoFicaPendente(c) && c.exigir_foto && extras[c.id] === true && extrasAntes[c.id] !== true && !lerFotosExtras(bruto.fotos_extras)[c.id]) {
        throw erro(400, 'VALIDACAO', `${c.rotulo}: tire a foto para comprovar.`, { campos: { [`extra_${c.id}`]: 'Tire a foto para comprovar.' } });
      }
    }
    const antes = { diesel_l: num(a.diesel_l), arla_l: num(a.arla_l), odometro_km: a.odometro_km, roleta: num(mv.roleta), roleta_nao_lida_motivo: mv.roleta_nao_lida_motivo, ...(e.extras ? { extras: extrasAntes } : {}) };
    await tx.abastecimentos.update({
      where: { id },
      data: {
        diesel_l: usaDiesel && diesel !== null ? arred1(diesel) : null,
        arla_l: a.veiculo.usa_arla && arla !== null ? arred1(arla) : null,
        odometro_km: e.odometro_km !== undefined ? e.odometro_km : a.odometro_km,
        flags,
        extras,
        justificativa: e.justificativa?.trim() || a.justificativa,
      },
    });
    if (leitura) await tx.movimento_veiculos.update({ where: { id: mv.id }, data: { ...leitura, atualizado_por: usuario.id } });
    const depois = { diesel_l: diesel, arla_l: arla, odometro_km: e.odometro_km ?? a.odometro_km, roleta: e.roleta ?? num(mv.roleta), roleta_nao_lida_motivo: e.roleta_nao_lida_motivo ?? mv.roleta_nao_lida_motivo, ...(e.extras ? { extras } : {}) };
    await auditar(tx, { entidade: 'abastecimento', entidade_id: id, acao: 'CORRIGIR', antes, depois, justificativa: e.justificativa ?? null, usuario_id: usuario.id });
    return id;
  });
}

/**
 * Concluir lançamento (veículo laranja): preenche só os campos obrigatórios que ficaram em branco.
 * Qualquer abastecedor do plantão (ou admin) pode concluir, sem janela de correção, enquanto o movimento estiver aberto.
 */
export async function concluir(
  id: string,
  usuario: { id: string; perfil: string },
  e: DadosLeitura & { diesel_l?: number | null; arla_l?: number | null; odometro_km?: number | null },
  foto: { buffer: Buffer } | null,
  fotosExtras: Record<string, Buffer> = {},
) {
  const a = await prisma.abastecimentos.findUnique({ where: { id }, include: { veiculo: true, movimento: true } });
  if (!a) throw erro(404, 'NAO_ENCONTRADO', 'Lançamento não encontrado.');
  const cfg = doDia(await obterConfig(), a.movimento);
  if (usuario.perfil === 'CONFERENTE') throw erro(403, 'SEM_PERMISSAO', 'Conferente não lança.');
  if (a.movimento.status !== 'ABERTO') throw erro(409, 'MOVIMENTO_FECHADO', 'O movimento está fechado.');
  const mv = await prisma.movimento_veiculos.findUniqueOrThrow({
    where: { movimento_id_veiculo_id: { movimento_id: a.movimento_id, veiculo_id: a.veiculo_id } },
  });
  const faltam = new Set(aConcluirDe(cfg, a.veiculo, a, mv));
  if (!faltam.size) throw erro(409, 'CONFLITO', `O lançamento do ${a.veiculo.numero_ordem} já está completo.`);
  const cs = cfg.campos_sistema;
  const erros: Record<string, string> = {};
  const vazio = (x: unknown) => x === null || x === undefined || (typeof x === 'number' && Number.isNaN(x));
  if (faltam.has('diesel') && vazio(e.diesel_l)) erros.diesel = `Informe ${cs.diesel.rotulo}.`;
  if (faltam.has('arla') && vazio(e.arla_l)) erros.arla = `Informe ${cs.arla.rotulo}. Zero é válido.`;
  if (faltam.has('km') && vazio(e.odometro_km)) erros.km = `Informe ${cs.km.rotulo}.`;
  if (faltam.has('foto') && !foto) erros.foto = `Tire a ${cs.foto.rotulo.toLowerCase()}.`;
  const veiculo = comCamposEfetivos(cfg, a.veiculo);
  // foto de contraprova dos campos que estão sendo concluídos agora
  const sisFaltam = [...faltam] as CampoSistemaId[];
  Object.assign(erros, validarFotosSistema(cfg, veiculo, e, (k) => !!fotosExtras[k] || !!lerFotosExtras(a.fotos_extras)[k], sisFaltam));
  if (Object.keys(erros).length) throw erro(400, 'VALIDACAO', Object.values(erros)[0], { campos: erros });
  const chavesFoto = camposSistemaComFoto(cfg, veiculo).filter((x) => faltam.has(x)).map(chaveFotoSistema).filter((k) => fotosExtras[k]);
  const diesel = faltam.has('diesel') ? e.diesel_l! : num(a.diesel_l);
  const arla = faltam.has('arla') ? e.arla_l! : num(a.arla_l);
  const vol = validarVolumes({
    diesel,
    usaDiesel: faltam.has('diesel'),
    arla,
    usaArla: faltam.has('arla'),
    tanqueDiesel: Number(a.veiculo.tanque_diesel_l),
    tanqueArla: num(a.veiculo.tanque_arla_l),
    dieselAltoPct: cfg.diesel_alto_pct,
  });
  if (Object.keys(vol.erros).length) throw erro(400, 'VALIDACAO', Object.values(vol.erros)[0], { campos: vol.erros });
  const leitura = faltam.has('roleta') ? await processarLeitura(prisma, veiculo, isoData(a.movimento.data_referencia)!, e, usuario.id, cfg) : null;
  const salvo = faltam.has('foto') && foto ? await salvarFoto(foto.buffer, a.veiculo.numero_ordem) : null;
  const novasFotos: FotosExtras = {};
  try {
    for (const k of chavesFoto) {
      const f = await salvarFoto(fotosExtras[k], a.veiculo.numero_ordem);
      novasFotos[k] = { path: f.rel, bytes: f.bytes };
    }
    await prisma.$transaction(async (tx) => {
      const data: Prisma.abastecimentosUncheckedUpdateInput = { flags: [...new Set([...a.flags, ...vol.flags])] };
      if (faltam.has('diesel')) data.diesel_l = arred1(diesel!);
      if (faltam.has('arla')) data.arla_l = arred1(arla!);
      if (faltam.has('km')) data.odometro_km = e.odometro_km!;
      if (salvo) Object.assign(data, { foto_path: salvo.rel, foto_bytes: salvo.bytes });
      if (Object.keys(novasFotos).length) data.fotos_extras = { ...lerFotosExtras(a.fotos_extras), ...novasFotos };
      await tx.abastecimentos.update({ where: { id }, data });
      if (leitura) await tx.movimento_veiculos.update({ where: { id: mv.id }, data: { ...leitura, atualizado_por: usuario.id } });
      await auditar(tx, {
        entidade: 'abastecimento',
        entidade_id: id,
        acao: 'CONCLUIR',
        depois: {
          ...(faltam.has('diesel') ? { diesel_l: diesel } : {}),
          ...(faltam.has('arla') ? { arla_l: arla } : {}),
          ...(faltam.has('km') ? { odometro_km: e.odometro_km } : {}),
          ...(leitura ? { roleta: e.roleta ?? null, roleta_nao_lida_motivo: e.roleta_nao_lida_motivo ?? null } : {}),
          ...(salvo ? { foto_path: salvo.rel } : {}),
          ...(Object.keys(novasFotos).length ? { fotos: Object.keys(novasFotos) } : {}),
        },
        usuario_id: usuario.id,
      });
    });
  } catch (err) {
    if (salvo) await apagarFoto(salvo.rel);
    for (const f of Object.values(novasFotos)) await apagarFoto(f.path);
    throw err;
  }
  return { id, avisos: vol.avisos };
}

/**
 * Volta ao veículo já abastecido para a conferência que ficou no "Não" (ex.: esperar esfriar para olhar a água):
 * grava o "Sim" (com a foto, se o campo exige). Qualquer abastecedor do plantão, com o movimento aberto.
 */
export async function conferir(id: string, usuario: { id: string; perfil: string }, campo: string, foto: Buffer | null) {
  const a = await prisma.abastecimentos.findUnique({ where: { id }, include: { veiculo: true, movimento: true } });
  if (!a) throw erro(404, 'NAO_ENCONTRADO', 'Lançamento não encontrado.');
  if (usuario.perfil === 'CONFERENTE') throw erro(403, 'SEM_PERMISSAO', 'Conferente não lança.');
  if (a.movimento.status !== 'ABERTO') throw erro(409, 'MOVIMENTO_FECHADO', 'O movimento está fechado.');
  const { cfg } = await cfgDoVeiculo(doDia(await obterConfig(), a.movimento), isoData(a.movimento.data_referencia)!, a.veiculo_id, respondidosDe(a));
  const c = camposDoVeiculo(cfg.campos_extras, a.veiculo.tipo).find((x) => x.id === campo);
  if (!c || !naoFicaPendente(c)) throw erro(400, 'VALIDACAO', 'Este campo não está pendente neste veículo.');
  const jaFeito = () => erro(409, 'CONFLITO', `${c.rotulo}: o ${a.veiculo.numero_ordem} já foi conferido.`);
  if (campoConferido(c, a.extras as ValoresExtras, [])) throw jaFeito();
  if (pedeFotoExtra(c) && !foto && !lerFotosExtras(a.fotos_extras)[campo]) {
    throw erro(400, 'VALIDACAO', `${c.rotulo}: tire a foto para comprovar.`, { campos: { [`extra_${campo}`]: 'Tire a foto para comprovar.' } });
  }
  const salvo = foto && pedeFotoExtra(c) ? await salvarFoto(foto, a.veiculo.numero_ordem) : null;
  let anterior: string | null = null;
  try {
    await prisma.$transaction(async (tx) => {
      // trava a linha: dois aparelhos podem confirmar ao mesmo tempo
      await tx.$queryRaw`SELECT id FROM abastecimentos WHERE id = ${id}::uuid FOR UPDATE`;
      const atual = await tx.abastecimentos.findUniqueOrThrow({ where: { id } });
      const extras = (atual.extras ?? {}) as ValoresExtras;
      if (extras[campo] === true) throw jaFeito();
      const fotos = lerFotosExtras(atual.fotos_extras);
      if (salvo) anterior = fotos[campo]?.path ?? null;
      await tx.abastecimentos.update({
        where: { id },
        data: { extras: { ...extras, [campo]: true }, ...(salvo ? { fotos_extras: { ...fotos, [campo]: { path: salvo.rel, bytes: salvo.bytes } } } : {}) },
      });
      await auditar(tx, {
        entidade: 'abastecimento',
        entidade_id: id,
        acao: 'CONFERIR',
        antes: { extras: { [campo]: extras[campo] ?? null } },
        depois: { extras: { [campo]: true }, ...(salvo ? { foto_path: salvo.rel } : {}) },
        usuario_id: usuario.id,
      });
    });
  } catch (err) {
    if (salvo) await apagarFoto(salvo.rel);
    throw err;
  }
  if (anterior) await apagarFoto(anterior);
  return id;
}

type ComMovimento = { usuario_id: string; registrado_em: Date; movimento: { status: string; data_referencia: Date } };

/** Quem pode corrigir (dados ou foto): admin com justificativa; o abastecedor, os seus, na janela ou no plantão. */
async function exigirPodeCorrigir(a: ComMovimento, usuario: { id: string; perfil: string }, justificativa: string | null | undefined) {
  const cfg = await obterConfig();
  if (usuario.perfil !== 'ADMIN') {
    if (a.usuario_id !== usuario.id) throw erro(403, 'SEM_PERMISSAO', 'Você só pode corrigir os seus lançamentos.');
    if (a.movimento.status !== 'ABERTO') throw erro(409, 'MOVIMENTO_FECHADO', 'O movimento está fechado.');
    const min = (Date.now() - a.registrado_em.getTime()) / 60_000;
    if (min > cfg.janela_correcao_min && !(await noPlantaoAtual(a.movimento))) {
      throw erro(403, 'JANELA_CORRECAO_EXPIRADA', `Passaram mais de ${cfg.janela_correcao_min} min. Peça a correção ao administrador.`);
    }
  } else if (!justificativa || justificativa.trim().length < 3) {
    throw erro(400, 'VALIDACAO', 'Informe a justificativa da correção.', { campos: { justificativa: 'Obrigatória' } });
  }
}

/** Aceita o JSON (texto do multipart ou objeto) e valida contra os campos configurados. */
function checarExtras(campos: CampoExtra[], tipoVeiculo: string, bruto: unknown, diaSemana: number): ValoresExtras {
  let entrada: Record<string, unknown> = {};
  if (typeof bruto === 'string' && bruto.trim()) {
    try {
      entrada = JSON.parse(bruto);
    } catch {
      throw erro(400, 'VALIDACAO', 'Campos extras inválidos.');
    }
  } else if (bruto && typeof bruto === 'object') entrada = bruto as Record<string, unknown>;
  const r = validarExtras(campos, tipoVeiculo, entrada, diaSemana);
  if (Object.keys(r.erros).length) {
    throw erro(400, 'VALIDACAO', Object.values(r.erros)[0], { campos: Object.fromEntries(Object.entries(r.erros).map(([k, v]) => [`extra_${k}`, v])) });
  }
  return r.valores;
}

/** Remove os valores dos campos que valem para o veículo (a correção manda todos de novo; vazio = apagar). */
function limparDoVeiculo(campos: CampoExtra[], tipoVeiculo: string, atuais: ValoresExtras, diaSemana: number): ValoresExtras {
  const ids = new Set(camposDoVeiculo(campos, tipoVeiculo, diaSemana).map((c) => c.id));
  return Object.fromEntries(Object.entries(atuais).filter(([k]) => !ids.has(k)));
}

/** Troca a foto do odômetro ou, com `campo`, a de um campo extra (abastecedor no plantão / janela; admin com justificativa). */
export async function trocarFoto(id: string, usuario: { id: string; perfil: string }, foto: Buffer, justificativa: string | null, campo: string | null = null) {
  const a = await prisma.abastecimentos.findUnique({ where: { id }, include: { veiculo: true, movimento: true } });
  if (!a) throw erro(404, 'NAO_ENCONTRADO', 'Lançamento não encontrado.');
  await exigirPodeCorrigir(a, usuario, justificativa);
  const cfg = await obterConfig();
  const fotosAntes = lerFotosExtras(a.fotos_extras);
  if (campo) {
    const c = cfg.campos_extras.find((x) => x.id === campo);
    const sis = CAMPOS_SISTEMA.find((x) => chaveFotoSistema(x) === campo);
    const pede = sis ? sis !== 'foto' && !!cfg.campos_sistema[sis].exigir_foto : !!c && pedeFotoExtra(c);
    if (!pede && !fotosAntes[campo]) throw erro(400, 'VALIDACAO', 'Este campo não pede foto.');
  }
  const anterior = campo ? fotosAntes[campo]?.path ?? 'REMOVIDA' : a.foto_path;
  const salvo = await salvarFoto(foto, a.veiculo.numero_ordem);
  try {
    await prisma.$transaction(async (tx) => {
      const comum = { flags: [...new Set([...a.flags, FLAGS.EDITADO])], justificativa: justificativa?.trim() || a.justificativa };
      await tx.abastecimentos.update({
        where: { id },
        data: campo
          ? { ...comum, fotos_extras: { ...fotosAntes, [campo]: { path: salvo.rel, bytes: salvo.bytes } } }
          : { ...comum, foto_path: salvo.rel, foto_bytes: salvo.bytes },
      });
      await auditar(tx, {
        entidade: 'abastecimento',
        entidade_id: id,
        acao: 'TROCAR_FOTO',
        antes: campo ? { campo, foto_path: anterior } : { foto_path: a.foto_path, foto_bytes: a.foto_bytes },
        depois: campo ? { campo, foto_path: salvo.rel } : { foto_path: salvo.rel, foto_bytes: salvo.bytes },
        justificativa: justificativa?.trim() || null,
        usuario_id: usuario.id,
      });
    });
  } catch (err) {
    await apagarFoto(salvo.rel);
    throw err;
  }
  // a foto anterior sai do disco (o caminho fica registrado na auditoria)
  await apagarFoto(anterior);
  return id;
}

export async function excluir(id: string, usuarioId: string, justificativa: string) {
  const r = await prisma.$transaction(async (tx) => {
    const a = await tx.abastecimentos.findUnique({ where: { id }, include: { veiculo: true, movimento: true } });
    if (!a) throw erro(404, 'NAO_ENCONTRADO', 'Lançamento não encontrado.');
    const mv = await tx.movimento_veiculos.findUniqueOrThrow({
      where: { movimento_id_veiculo_id: { movimento_id: a.movimento_id, veiculo_id: a.veiculo_id } },
    });
    await tx.abastecimentos.delete({ where: { id } });
    if (a.movimento.status === 'ABERTO') {
      if (mv.na_lista) {
        await tx.movimento_veiculos.update({ where: { id: mv.id }, data: { situacao: 'PENDENTE', atualizado_por: usuarioId } });
      } else {
        await tx.movimento_veiculos.delete({ where: { id: mv.id } });
      }
    } else {
      let motivo = await tx.motivos_nao_abastecimento.findFirst({ where: { sistema: true, descricao: 'Lançamento excluído' } });
      if (!motivo) motivo = await tx.motivos_nao_abastecimento.create({ data: { descricao: 'Lançamento excluído', sistema: true, ordem: 99 } });
      await tx.movimento_veiculos.update({
        where: { id: mv.id },
        data: {
          situacao: 'NAO_ABASTECIDO',
          motivo_id: motivo.id,
          observacao: justificativa,
          ciencia_por: usuarioId,
          ciencia_em: new Date(),
          ciencia_texto: `Lançamento excluído pelo administrador: ${justificativa}`,
          atualizado_por: usuarioId,
        },
      });
    }
    await auditar(tx, {
      entidade: 'abastecimento',
      entidade_id: id,
      acao: 'EXCLUIR',
      antes: { numero_ordem: a.veiculo.numero_ordem, diesel_l: num(a.diesel_l), arla_l: num(a.arla_l), usuario_id: a.usuario_id, registrado_em: a.registrado_em, foto_path: a.foto_path },
      justificativa,
      usuario_id: usuarioId,
    });
    return a.foto_path;
  });
  // a foto é mantida no disco até a retenção (prova do lançamento excluído)
  return { ok: true, foto_mantida: r };
}
