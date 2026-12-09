import type { ReactNode } from 'react';
import { formatDataBR, formatInteiro, parseInteiro, sufixoCampo } from '@cbh/shared';
import { useApp } from '../lib/contexto';

export function Campo({ rotulo, erro, dica, children, htmlFor }: { rotulo: ReactNode; erro?: string; dica?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label className="campo-label" htmlFor={htmlFor}>{rotulo}</label>
      {children}
      {erro ? <p className="campo-erro" role="alert">{erro}</p> : dica ? <p className="campo-dica">{dica}</p> : null}
    </div>
  );
}

export interface EstadoLeitura {
  valor: string;
  naoLida: boolean;
  motivoNaoLida: string;
  complemento: string;
  confirma: boolean;
}
export const leituraVazia = (valor = ''): EstadoLeitura => ({ valor, naoLida: false, motivoNaoLida: '', complemento: '', confirma: false });

export function analisarLeitura(valor: string, anterior: number | null | undefined, saltoMax: number) {
  const n = parseInteiro(valor);
  if (n === null || n < 0) return { n: null, delta: null, tipo: null as null | 'normal' | 'parado' | 'menor' | 'salto' };
  if (anterior === null || anterior === undefined) return { n, delta: null, tipo: 'normal' as const };
  const delta = n - anterior;
  const tipo = delta < 0 ? 'menor' : delta === 0 ? 'parado' : delta > saltoMax ? 'salto' : 'normal';
  return { n, delta, tipo: tipo as 'normal' | 'parado' | 'menor' | 'salto' };
}

/** Converte o estado da leitura nos campos da API. */
export function camposLeitura(l: EstadoLeitura): { roleta?: number; roleta_nao_lida_motivo?: string; confirma_leitura?: boolean } {
  if (l.naoLida) {
    const m = l.motivoNaoLida + (l.complemento.trim() ? `: ${l.complemento.trim()}` : '');
    return { roleta_nao_lida_motivo: m };
  }
  const n = parseInteiro(l.valor);
  return n === null ? {} : { roleta: n, confirma_leitura: l.confirma || undefined };
}

export function leituraValida(l: EstadoLeitura, anterior: number | null | undefined, saltoMax: number) {
  if (l.naoLida) return !!l.motivoNaoLida && (l.motivoNaoLida !== 'Outro' || l.complemento.trim().length > 1);
  const a = analisarLeitura(l.valor, anterior, saltoMax);
  if (a.n === null) return false;
  if ((a.tipo === 'menor' || a.tipo === 'salto') && !l.confirma) return false;
  return true;
}

/** Campo da roleta com Δ ao vivo, confirmação de leitura menor/salto e "Não consegui ler" (RN-06). */
export function CampoRoleta({
  id,
  l,
  set,
  anterior,
  anteriorData,
  erro,
  permitirNaoLida = true,
  autoFocus,
  noLancamento,
}: {
  id: string;
  l: EstadoLeitura;
  set: (l: EstadoLeitura) => void;
  anterior?: number | null;
  anteriorData?: string | null;
  erro?: string;
  permitirNaoLida?: boolean;
  autoFocus?: boolean;
  /** no formulário de lançamento a roleta pode ser opcional ou "pode concluir depois"; nos outros é sempre pedida */
  noLancamento?: boolean;
}) {
  const { config } = useApp();
  const cr = config.campos_sistema.roleta;
  const a = analisarLeitura(l.valor, anterior, config.roleta_salto_max);
  return (
    <div className="flex flex-col gap-2">
      {!l.naoLida && (
        <Campo
          htmlFor={id}
          rotulo={noLancamento ? cr.rotulo + sufixoCampo(cr) : cr.obrigatorio ? cr.rotulo : `${cr.rotulo} (opcional)`}
          erro={erro}
          dica={anterior !== null && anterior !== undefined ? <>{config.campos_sistema.roleta.dica ? `${config.campos_sistema.roleta.dica} · ` : ''}Última leitura: <b className="num text-base">{formatInteiro(anterior)}</b>{anteriorData ? ` em ${formatDataBR(anteriorData)}` : ''}</> : 'Sem leitura anterior'}
        >
          <input
            id={id}
            className="input input-grande"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            enterKeyHint="next"
            placeholder={config.campos_sistema.roleta.exemplo || undefined}
            value={l.valor}
            autoFocus={autoFocus}
            onChange={(e) => set({ ...l, valor: e.target.value.replace(/\D/g, ''), confirma: false })}
            aria-invalid={!!erro}
            data-testid="campo-roleta"
          />
        </Campo>
      )}
      {!l.naoLida && a.delta !== null && (
        <div
          className={`text-sm font-semibold rounded-[var(--r-sm)] px-3 py-2 ${a.tipo === 'normal' ? 'bg-surface-2' : a.tipo === 'parado' ? 'bg-surface-2 text-muted' : 'pill-warn !rounded-[var(--r-sm)]'}`}
          data-testid="delta-roleta"
        >
          {a.tipo === 'normal' && <>Δ <span className="num text-lg">{formatInteiro(a.delta)}</span> passageiros</>}
          {a.tipo === 'parado' && <>Mesma leitura: veículo parado</>}
          {a.tipo === 'menor' && <>Leitura menor que a anterior ({formatInteiro(a.delta)})</>}
          {a.tipo === 'salto' && <>Salto de {formatInteiro(a.delta)} passageiros (limite {formatInteiro(config.roleta_salto_max)})</>}
        </div>
      )}
      {!l.naoLida && (a.tipo === 'menor' || a.tipo === 'salto') && (
        <label className="check">
          <input type="checkbox" checked={l.confirma} onChange={(e) => set({ ...l, confirma: e.target.checked })} data-testid="confirma-leitura" />
          <span>Confirmo a leitura (troca ou zeramento da roleta)</span>
        </label>
      )}
      {permitirNaoLida && (
        <label className="check !py-2">
          <input type="checkbox" checked={l.naoLida} onChange={(e) => set({ ...l, naoLida: e.target.checked })} data-testid="nao-consegui-ler" />
          <span className="font-medium">Não consegui ler a roleta</span>
        </label>
      )}
      {l.naoLida && (
        <div className="flex flex-col gap-2">
          <Campo rotulo="Motivo de não ter lido" htmlFor={`${id}-motivo`} erro={erro}>
            <select id={`${id}-motivo`} className="input" value={l.motivoNaoLida} onChange={(e) => set({ ...l, motivoNaoLida: e.target.value })}>
              <option value="">Escolha…</option>
              {config.motivos_roleta_nao_lida.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Campo>
          {l.motivoNaoLida && (
            <input className="input" placeholder={l.motivoNaoLida === 'Outro' ? 'Descreva (obrigatório)' : 'Complemento (opcional)'} value={l.complemento} onChange={(e) => set({ ...l, complemento: e.target.value })} />
          )}
        </div>
      )}
    </div>
  );
}

export function Info({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.8rem] text-muted font-semibold">{rotulo}</dt>
      <dd className="font-semibold truncate">{children}</dd>
    </div>
  );
}
