import type { Situacao } from './enums';

export interface ItemConferencia {
  veiculo_id: string;
  numero_ordem: string;
  situacao: Situacao;
  na_lista: boolean;
  usa_roleta: boolean;
  roleta: number | null;
  roleta_nao_lida_motivo: string | null;
  ciencia_em?: Date | string | null;
  /** Campos obrigatórios deixados para concluir depois (veículo laranja). */
  a_concluir?: string[];
}

export interface ResultadoFechamento {
  ok: boolean;
  pendentes: { veiculo_id: string; numero_ordem: string }[];
  leiturasFaltando: { veiculo_id: string; numero_ordem: string }[];
  aConcluir: { veiculo_id: string; numero_ordem: string }[];
}

/** RN-06 / RN-09: o movimento só fecha com a lista inteira conferida e as leituras feitas. */
export function verificarFechamento(itens: ItemConferencia[]): ResultadoFechamento {
  const ord = (a: { numero_ordem: string }, b: { numero_ordem: string }) =>
    a.numero_ordem.localeCompare(b.numero_ordem, 'pt-BR', { numeric: true });
  const pendentes = itens
    .filter((i) => i.na_lista && (i.situacao === 'PENDENTE' || (i.situacao === 'NAO_ABASTECIDO' && i.ciencia_em === null)))
    .map(({ veiculo_id, numero_ordem }) => ({ veiculo_id, numero_ordem }))
    .sort(ord);
  const leiturasFaltando = itens
    .filter((i) => i.situacao !== 'PENDENTE' && i.usa_roleta && i.roleta === null && !i.roleta_nao_lida_motivo)
    .map(({ veiculo_id, numero_ordem }) => ({ veiculo_id, numero_ordem }))
    .sort(ord);
  const aConcluir = itens
    .filter((i) => i.situacao === 'ABASTECIDO' && (i.a_concluir?.length ?? 0) > 0)
    .map(({ veiculo_id, numero_ordem }) => ({ veiculo_id, numero_ordem }))
    .sort(ord);
  return { ok: pendentes.length === 0 && leiturasFaltando.length === 0 && aConcluir.length === 0, pendentes, leiturasFaltando, aConcluir };
}
