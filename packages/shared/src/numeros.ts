/** Converte texto digitado em pt-BR ("1.234,5", "12,5", "12.5") em número. Retorna null se vazio/ inválido. */
export function parseDecimalBR(valor: unknown): number | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  let s = String(valor).trim().replace(/\s/g, '');
  if (s === '') return null;
  const temVirgula = s.includes(',');
  if (temVirgula) {
    // vírgula é o separador decimal; pontos são milhar
    s = s.replace(/\./g, '').replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function parseInteiro(valor: unknown): number | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'number') return Number.isInteger(valor) ? valor : null;
  const s = String(valor).trim().replace(/[.\s]/g, '');
  if (s === '' || !/^-?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

const fmt1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
const fmt0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
export function formatLitros(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return fmt1.format(n);
}
export function formatInteiro(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return fmt0.format(n);
}
export function formatPct(n: number | null | undefined, casas = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: casas }).format(n) + '%';
}

/** Arredonda para 1 casa decimal (numeric(6,1)). */
export function arred1(n: number): number {
  return Math.round(n * 10) / 10;
}
