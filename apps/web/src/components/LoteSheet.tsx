import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatInteiro } from '@cbh/shared';
import { api, ApiError, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import type { ItemQuadro } from '../lib/tipos';
import { analisarLeitura } from './Campos';
import { IcAlerta, IcX } from './Icones';
import { Sheet } from './Sheet';
import { useToast } from './Toast';

interface Resultado {
  marcados: { numero_ordem: string }[];
  ignorados: { numero_ordem?: string; motivo: string; mensagem?: string }[];
}

/** Confirmação da seleção múltipla (RN-09): uma linha por veículo com a roleta, um motivo para todos e ciência. */
export function LoteSheet({ itens, movimentoId, aoFechar, aoRemover, aoConcluir }: { itens: ItemQuadro[]; movimentoId: string; aoFechar: () => void; aoRemover: (id: string) => void; aoConcluir: () => void }) {
  const { config, usuario } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const [roletas, setRoletas] = useState<Record<string, string>>({});
  const [motivo, setMotivo] = useState('');
  const [obs, setObs] = useState('');
  const [ciencia, setCiencia] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const linhas = useMemo(
    () =>
      itens.map((i) => {
        const v = roletas[i.veiculo_id] ?? '';
        const a = i.usa_roleta ? analisarLeitura(v, i.ultima_roleta, config.roleta_salto_max) : null;
        const sozinho = a?.tipo === 'menor' || a?.tipo === 'salto';
        const ok = !i.usa_roleta || (a?.n !== null && !sozinho) || (!v.trim() && !config.campos_sistema.roleta.obrigatorio);
        return { i, v, a, sozinho, ok };
      }),
    [itens, roletas, config.roleta_salto_max, config.campos_sistema.roleta.obrigatorio],
  );
  const n = itens.length;
  const pode = n > 0 && !!motivo && ciencia && linhas.every((l) => l.ok);
  const diarios = itens.filter((i) => i.diario_obrigatorio);

  const m = useMutation({
    mutationFn: () =>
      api<Resultado>(`/api/movimentos/${movimentoId}/nao-abastecidos`, {
        method: 'POST',
        json: { itens: linhas.map((l) => ({ veiculo_id: l.i.veiculo_id, roleta: l.i.usa_roleta && l.v.trim() ? Number(l.v) : undefined })), motivo_id: motivo, ciencia, observacao: obs || null },
      }),
    onSuccess: (r) => {
      qc.invalidateQueries();
      if (r.ignorados.length) {
        toast(`${r.marcados.length} marcados. Ignorados: ${r.ignorados.map((x) => `${x.numero_ordem ?? '?'} (${x.motivo === 'JA_CONFERIDO' ? 'já conferido' : 'marque sozinho'})`).join(', ')}`, 'info');
      } else {
        toast(`${r.marcados.length} veículos marcados como NÃO ABASTECIDO`, 'info');
      }
      aoConcluir();
    },
    onError: (e) => setErro(e instanceof ApiError ? e.message : mensagemErro(e)),
  });

  return (
    <Sheet aberto aoFechar={aoFechar} id="lote" titulo={`Não abasteceram (${n})`}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (pode) m.mutate(); }}>
        <ul className="flex flex-col gap-2" data-testid="lote-linhas">
          {linhas.map(({ i, v, a, sozinho }) => (
            <li key={i.veiculo_id} className="rounded-[var(--r-sm)] border border-line p-2 pl-3">
              <div className="flex items-center gap-2">
                <span className="num text-2xl w-20 shrink-0">{i.numero_ordem}</span>
                {i.usa_roleta ? (
                  <input
                    className="input !min-h-12 num !text-xl flex-1 min-w-0"
                    inputMode="numeric"
                    placeholder="Roleta"
                    aria-label={`Roleta do ${i.numero_ordem}`}
                    value={v}
                    onChange={(e) => setRoletas((r) => ({ ...r, [i.veiculo_id]: e.target.value.replace(/\D/g, '') }))}
                    data-testid="lote-roleta"
                  />
                ) : (
                  <span className="flex-1 text-sm text-muted">sem roleta</span>
                )}
                <button type="button" className="btn btn-ghost btn-sm !px-2" aria-label={`Tirar ${i.numero_ordem} do lote`} onClick={() => aoRemover(i.veiculo_id)}><IcX /></button>
              </div>
              {i.usa_roleta && (
                <p className={`text-xs mt-1 ${sozinho ? 'text-warn font-bold' : 'text-muted'}`}>
                  Última: {i.ultima_roleta !== null && i.ultima_roleta !== undefined ? formatInteiro(i.ultima_roleta) : '—'}
                  {a?.delta !== null && a?.delta !== undefined && !sozinho && ` · Δ ${formatInteiro(a.delta)}${a.tipo === 'parado' ? ' (parado)' : ''}`}
                  {sozinho && ' · leitura menor ou salto grande: marque sozinho (toque no ×)'}
                </p>
              )}
              {i.diario_obrigatorio && <p className="text-xs text-warn font-semibold mt-0.5">600 L: não deveria ficar sem abastecer</p>}
            </li>
          ))}
        </ul>
        {diarios.length > 0 && (
          <p className="pill-warn rounded-[var(--r-sm)] p-3 text-sm font-semibold flex gap-2"><IcAlerta className="shrink-0" />{diarios.length} veículo(s) de abastecimento diário obrigatório no lote.</p>
        )}
        <fieldset>
          <legend className="campo-label">Motivo (para todos)</legend>
          <div className="flex flex-wrap gap-2">
            {config.motivos.map((mo) => (
              <button type="button" key={mo.id} className="chip" aria-pressed={motivo === mo.id} onClick={() => setMotivo(mo.id)} data-testid="motivo">{mo.descricao}</button>
            ))}
          </div>
        </fieldset>
        <div>
          <label className="campo-label" htmlFor="obs-lote">Observação <span className="text-muted font-normal">(opcional)</span></label>
          <textarea id="obs-lote" className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} />
        </div>
        <label className="check">
          <input type="checkbox" checked={ciencia} onChange={(e) => setCiencia(e.target.checked)} data-testid="ciencia" />
          <span className="font-semibold">Estou ciente de que estes {n} veículos não foram abastecidos neste movimento</span>
        </label>
        {ciencia && <p className="text-sm text-muted -mt-2">Fica registrado: <b>{usuario?.nome}</b></p>}
        {erro && <p className="campo-erro">{erro}</p>}
        <button className="btn btn-bad btn-lg btn-block" disabled={!pode || m.isPending} data-testid="confirmar-lote">
          Marcar {n} como NÃO ABASTECIDO
        </button>
      </form>
    </Sheet>
  );
}
