import { diasEntre } from './datas';

export type NivelAT = 'ok' | 'atencao' | 'critico';

/** RN-11: dias sem abastecer → situação da AT */
export function situacaoAT(dias: number | null, atencao = 25, critico = 30): NivelAT {
  if (dias === null) return 'ok';
  if (dias >= critico) return 'critico';
  if (dias >= atencao) return 'atencao';
  return 'ok';
}

export function diasSemAbastecer(ultimoISO: string | null, hojeISO: string): number | null {
  if (!ultimoISO) return null;
  return Math.max(0, diasEntre(ultimoISO.slice(0, 10), hojeISO));
}

/**
 * RN-10: quantos movimentos seguidos (do mais recente para trás) o veículo ficou sem abastecer.
 * `historico` = situações do veículo nos movimentos, do mais recente para o mais antigo.
 * null = veículo não estava no movimento (não conta, mas também não interrompe).
 */
export function movimentosSeguidosSemAbastecer(historico: (string | null)[]): number {
  let n = 0;
  for (const s of historico) {
    if (s === null) continue;
    if (s === 'ABASTECIDO') break;
    if (s === 'NAO_ABASTECIDO') n++;
    else if (s === 'PENDENTE') continue;
  }
  return n;
}
