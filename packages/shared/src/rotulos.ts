export interface VeiculoRotulo {
  id: string;
  numero_ordem: string;
  tipo?: string;
}

/**
 * Rótulo da célula do quadro: 3 últimos dígitos do nº de ordem.
 * Se dois veículos tiverem o mesmo sufixo, usa o menor sufixo que os diferencie (ou o número inteiro).
 * Veículos que não são ônibus mostram o número inteiro.
 * Retorna mapa id → { rotulo, completo } (completo = mostrar com fonte menor).
 */
export function calcularRotulos(
  veiculos: VeiculoRotulo[],
  modo: 'sufixo' | 'completo' = 'sufixo',
  digitos = 3,
): Map<string, { rotulo: string; completo: boolean }> {
  const res = new Map<string, { rotulo: string; completo: boolean }>();
  const candidatos = veiculos.filter((v) => modo === 'sufixo' && (v.tipo === undefined || v.tipo === 'ONIBUS'));
  for (const v of veiculos) {
    if (!candidatos.includes(v)) res.set(v.id, { rotulo: v.numero_ordem, completo: true });
  }
  for (const v of candidatos) {
    const n = v.numero_ordem;
    let len = Math.min(digitos, n.length);
    while (len < n.length) {
      const suf = n.slice(-len);
      const colide = candidatos.some((o) => o !== v && o.numero_ordem.slice(-len) === suf);
      if (!colide) break;
      len++;
    }
    const rotulo = n.slice(-len);
    res.set(v.id, { rotulo, completo: len > digitos || rotulo === n && n.length > digitos });
  }
  return res;
}

export function compararNumeroOrdem(a: string, b: string): number {
  return a.localeCompare(b, 'pt-BR', { numeric: true });
}
