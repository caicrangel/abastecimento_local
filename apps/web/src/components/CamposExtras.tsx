import { camposDoVeiculo, formatarExtra, validarExtras, type CampoExtra, type ValoresExtras } from '@cbh/shared';
import { Campo, Info } from './Campos';

/** Valores do formulário: sempre texto (o servidor converte). */
export type EstadoExtras = Record<string, string>;

export const extrasVazios = (): EstadoExtras => ({});

/** Valores já gravados → texto do formulário (correção). */
export function extrasParaForm(v: ValoresExtras | undefined | null): EstadoExtras {
  return Object.fromEntries(Object.entries(v ?? {}).map(([k, x]) => [k, typeof x === 'boolean' ? (x ? 'sim' : 'nao') : typeof x === 'number' ? String(x).replace('.', ',') : String(x)]));
}

/** Valida no aparelho (mesma regra do servidor) e devolve o que enviar. */
export function checarExtrasForm(campos: CampoExtra[], tipoVeiculo: string, e: EstadoExtras, diaSemana?: number) {
  return validarExtras(campos, tipoVeiculo, e, diaSemana);
}

/** Campos extras configurados pelo admin, para o tipo do veículo. */
export function CamposExtras({ campos, tipoVeiculo, valores, set, erros = {}, prefixo = 'extra', diaSemana }: { campos: CampoExtra[]; tipoVeiculo: string; valores: EstadoExtras; set: (v: EstadoExtras) => void; erros?: Record<string, string>; prefixo?: string; diaSemana?: number }) {
  const lista = camposDoVeiculo(campos, tipoVeiculo, diaSemana);
  if (!lista.length) return null;
  const mudar = (id: string, v: string) => set({ ...valores, [id]: v });
  return (
    <>
      {lista.map((c) => {
        const id = `${prefixo}-${c.id}`;
        const v = valores[c.id] ?? '';
        const erro = erros[c.id] || erros[`extra_${c.id}`];
        const rotulo = (
          <>
            {c.rotulo}
            {c.unidade && <span className="text-muted font-normal"> ({c.unidade})</span>}
            {!c.obrigatorio && <span className="text-muted font-normal"> (opcional)</span>}
          </>
        );
        if (c.tipo === 'sim_nao' || (c.tipo === 'opcoes' && c.opcoes.length <= 6)) {
          const ops: [string, string][] = c.tipo === 'sim_nao' ? [['sim', 'Sim'], ['nao', 'Não']] : c.opcoes.map((o) => [o, o]);
          return (
            <section key={c.id} data-testid={`campo-extra-${c.id}`}>
              <div role="group" aria-labelledby={`${id}-r`}>
                <span className="campo-label" id={`${id}-r`}>{rotulo}</span>
                <div className="flex flex-wrap gap-2">
                  {ops.map(([val, txt]) => (
                    <button type="button" key={val} className="chip flex-1 justify-center min-h-12 !text-base" aria-pressed={v === val} onClick={() => mudar(c.id, v === val && !c.obrigatorio ? '' : val)}>{txt}</button>
                  ))}
                </div>
                {erro ? <p className="campo-erro" role="alert">{erro}</p> : c.dica ? <p className="campo-dica">{c.dica}</p> : null}
              </div>
            </section>
          );
        }
        return (
          <section key={c.id} data-testid={`campo-extra-${c.id}`}>
            <Campo rotulo={rotulo} htmlFor={id} erro={erro} dica={c.dica || undefined}>
              {c.tipo === 'opcoes' ? (
                <select id={id} className="input input-grande" value={v} onChange={(e) => mudar(c.id, e.target.value)} aria-invalid={!!erro}>
                  <option value="">Escolha…</option>
                  {c.opcoes.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input
                  id={id}
                  className={`input ${c.tipo === 'texto' ? '' : 'input-grande'}`}
                  inputMode={c.tipo === 'inteiro' ? 'numeric' : c.tipo === 'decimal' ? 'decimal' : 'text'}
                  autoComplete="off"
                  maxLength={c.tipo === 'texto' ? 200 : 20}
                  placeholder={c.exemplo || undefined}
                  value={v}
                  onChange={(e) => mudar(c.id, c.tipo === 'inteiro' ? e.target.value.replace(/[^\d-]/g, '') : e.target.value)}
                  aria-invalid={!!erro}
                />
              )}
            </Campo>
          </section>
        );
      })}
    </>
  );
}

/** Exibição (detalhe/confirmar): só o que tem valor; campos que não existem mais aparecem pelo id. */
export function InfoExtras({ campos, valores }: { campos: CampoExtra[]; valores: ValoresExtras | undefined | null }) {
  const ents = Object.entries(valores ?? {}).filter(([, v]) => v !== '' && v !== null && v !== undefined);
  if (!ents.length) return null;
  const porId = new Map(campos.map((c) => [c.id, c]));
  return (
    <>
      {ents.map(([k, v]) => {
        const c = porId.get(k);
        return <Info key={k} rotulo={c?.rotulo ?? k}>{formatarExtra(c, v)}</Info>;
      })}
    </>
  );
}
