import { FLAGS } from './enums';

export interface EntradaVolumes {
  diesel: number | null;
  /** Diesel pedido para o veículo (padrão: sim). Não pedido: o valor é ignorado. */
  usaDiesel?: boolean;
  /** Diesel pedido mas opcional (vazio vale). */
  dieselOpcional?: boolean;
  arla: number | null;
  usaArla: boolean;
  /** ARLA pedido mas opcional (vazio vale). Padrão: obrigatório. */
  arlaOpcional?: boolean;
  tanqueDiesel: number;
  tanqueArla: number | null;
  dieselAltoPct: number; // padrão 95
}

export interface ResultadoVolumes {
  erros: Record<string, string>;
  avisos: string[];
  flags: string[];
}

/** RN-05 / RN-07 */
export function validarVolumes(e: EntradaVolumes): ResultadoVolumes {
  const erros: Record<string, string> = {};
  const avisos: string[] = [];
  const flags: string[] = [];
  const usaDiesel = e.usaDiesel ?? true;
  const dieselVazio = e.diesel === null || !Number.isFinite(e.diesel);
  if (!usaDiesel || (dieselVazio && e.dieselOpcional)) {
    // não pedido ou opcional em branco
  } else if (e.diesel === null || !Number.isFinite(e.diesel)) {
    erros.diesel = 'Informe o diesel (L).';
  } else if (e.diesel <= 0) {
    erros.diesel = 'Diesel deve ser maior que zero.';
  } else if (e.diesel > e.tanqueDiesel) {
    erros.diesel = `Diesel acima da capacidade do tanque (${e.tanqueDiesel} L).`;
  } else if (e.diesel >= (e.tanqueDiesel * e.dieselAltoPct) / 100) {
    avisos.push(`Diesel ≥ ${e.dieselAltoPct}% do tanque.`);
    flags.push(FLAGS.DIESEL_ALTO);
  }
  if (e.usaArla) {
    if ((e.arla === null || !Number.isFinite(e.arla)) && e.arlaOpcional) {
      // vazio permitido
    } else if (e.arla === null || !Number.isFinite(e.arla)) {
      erros.arla = 'Informe o ARLA (L). Zero é válido.';
    } else if (e.arla < 0) {
      erros.arla = 'ARLA não pode ser negativo.';
    } else if (e.tanqueArla !== null && e.tanqueArla !== undefined && e.arla > e.tanqueArla) {
      erros.arla = `ARLA acima da capacidade do tanque (${e.tanqueArla} L).`;
    }
  }
  return { erros, avisos, flags };
}
