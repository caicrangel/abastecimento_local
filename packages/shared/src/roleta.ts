import { FLAGS } from './enums';

export interface LeituraAnterior {
  roleta: number;
  data_referencia: string;
}

export interface EntradaLeitura {
  roleta: number;
  anterior: LeituraAnterior | null;
  /** Quantos movimentos a leitura cobre desde a anterior (1 = movimento imediatamente anterior). */
  movimentosEntre?: number;
  saltoMax: number;
  /** "Confirmo a leitura (troca ou zeramento da roleta)" */
  confirma?: boolean;
}

export interface ResultadoLeitura {
  ok: boolean;
  /** Se !ok: leitura menor ou salto exigem confirmação explícita. */
  exigeConfirmacao: null | 'ROLETA_MENOR' | 'SALTO_ROLETA';
  passageiros: number | null;
  roleta_anterior: number | null;
  movimentos_acumulados: number | null;
  flags: string[];
  parado: boolean;
}

/** RN-06: calcula Δ da roleta e flags. Função pura (compartilhada entre front e API). */
export function calcularLeitura(e: EntradaLeitura): ResultadoLeitura {
  if (!Number.isInteger(e.roleta) || e.roleta < 0) {
    throw new Error('Roleta deve ser inteiro ≥ 0');
  }
  if (!e.anterior) {
    return {
      ok: true,
      exigeConfirmacao: null,
      passageiros: null,
      roleta_anterior: null,
      movimentos_acumulados: null,
      flags: [],
      parado: false,
    };
  }
  const delta = e.roleta - e.anterior.roleta;
  const acumulados = e.movimentosEntre && e.movimentosEntre > 1 ? e.movimentosEntre : 1;
  const flags: string[] = [];
  let exige: ResultadoLeitura['exigeConfirmacao'] = null;
  if (delta < 0) {
    flags.push(FLAGS.ROLETA_MENOR);
    exige = 'ROLETA_MENOR';
  } else if (delta > e.saltoMax) {
    flags.push(FLAGS.SALTO_ROLETA);
    exige = 'SALTO_ROLETA';
  }
  const ok = exige === null || e.confirma === true;
  return {
    ok,
    exigeConfirmacao: exige,
    // leitura menor (troca/zeramento): não dá para calcular passageiros
    passageiros: delta < 0 ? null : delta,
    roleta_anterior: e.anterior.roleta,
    movimentos_acumulados: acumulados,
    flags,
    parado: delta === 0,
  };
}

/** Quantos movimentos (datas de referência) existem entre a leitura anterior (exclusive) e a atual (inclusive). */
export function contarMovimentosEntre(datasMovimentos: string[], dataAnterior: string, dataAtual: string): number {
  const n = datasMovimentos.filter((d) => d > dataAnterior && d <= dataAtual).length;
  return Math.max(1, n);
}
