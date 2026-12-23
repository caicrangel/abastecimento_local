import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDataBR, TIPO_LABEL, type TipoVeiculo } from '@cbh/shared';
import { api, mensagemErro } from '../lib/api';
import { useToast } from './Toast';
import { IcX } from './Icones';

type Situacao = 'feito' | 'hoje' | 'atrasado' | 'em_dia';

interface Divisao {
  campo: { id: string; rotulo: string; ciclo: number; repescagem: boolean; inicio: string | null };
  data: string;
  slot_hoje: number;
  dias: { slot: number; nome: string; total: number }[];
  veiculos: { veiculo_id: string; numero_ordem: string; tipo: TipoVeiculo; slot: number; ultima: string | null; situacao: Situacao }[];
}

const SITUACAO: Record<Situacao, string> = {
  feito: 'Conferido hoje',
  hoje: 'Pedido hoje',
  atrasado: 'Atrasado',
  em_dia: 'Em dia',
};

/** Admin: a frota dividida pelos dias do rodízio de um campo. Tocar num veículo permite mudar o dia dele. */
export function RodizioFrota({ campoId }: { campoId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [movendo, setMovendo] = useState<Divisao['veiculos'][number] | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const q = useQuery({ queryKey: ['rodizio', campoId], queryFn: () => api<Divisao>(`/api/rodizio/${campoId}`) });
  const atualizar = () => qc.invalidateQueries({ queryKey: ['rodizio', campoId] });
  const mover = useMutation({
    mutationFn: ({ veiculo, slot }: { veiculo: string; slot: number }) => api(`/api/rodizio/${campoId}/veiculos/${veiculo}`, { method: 'PATCH', json: { slot } }),
    onSuccess: () => { setMovendo(null); atualizar(); },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });
  const redividir = useMutation({
    mutationFn: () => api(`/api/rodizio/${campoId}/redistribuir`, { method: 'POST' }),
    onSuccess: () => { setConfirmar(false); atualizar(); toast('Frota dividida de novo', 'sucesso'); },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });

  if (q.isLoading) return <div className="skeleton h-40 w-full" />;
  if (q.isError || !q.data) return <p className="campo-erro">{q.error ? mensagemErro(q.error) : 'Não deu para carregar a divisão.'}</p>;
  const d = q.data;
  const conta = (s: Situacao) => d.veiculos.filter((v) => v.situacao === s).length;
  const media = d.veiculos.length / d.campo.ciclo;

  return (
    <div className="rodizio" data-testid="rodizio-frota">
      <div className="rodizio-resumo">
        <p className="text-sm">
          <b className="num text-base">{d.veiculos.length}</b> veículos · cerca de <b className="num text-base">{Math.ceil(media)}</b> por dia.
          {' '}Hoje ({formatDataBR(d.data)}): <b>{conta('hoje') + conta('feito')}</b> do dia{conta('feito') ? <>, <b className="text-ok">{conta('feito')}</b> já conferidos</> : null}
          {conta('atrasado') ? <>, <b className="text-bad" data-testid="rodizio-atrasados">{conta('atrasado')} atrasados</b></> : null}.
        </p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmar(true)} data-testid="rodizio-redividir">Dividir de novo</button>
      </div>
      {confirmar && (
        <div className="rodizio-aviso" role="alert">
          <p className="text-sm flex-1">Divide a frota por igual outra vez. Os dias mudam a partir de hoje e ninguém fica atrasado pela troca.</p>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmar(false)}>Voltar</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={redividir.isPending} onClick={() => redividir.mutate()} data-testid="rodizio-confirmar-redividir">Dividir de novo</button>
          </div>
        </div>
      )}
      {movendo && (
        <div className="rodizio-aviso" data-testid="rodizio-mover">
          <p className="text-sm">Mudar o dia do <b className="num text-base">{movendo.numero_ordem}</b>:</p>
          <div className="flex flex-wrap gap-1.5">
            {d.dias.map((x) => (
              <button key={x.slot} type="button" className="chip !min-h-9" aria-pressed={x.slot === movendo.slot} disabled={mover.isPending}
                onClick={() => (x.slot === movendo.slot ? setMovendo(null) : mover.mutate({ veiculo: movendo.veiculo_id, slot: x.slot }))}
                data-testid={`rodizio-mover-${x.slot}`}
              >{x.nome}</button>
            ))}
            <button type="button" className="btn btn-ghost btn-sm btn-icone" onClick={() => setMovendo(null)} aria-label="Cancelar"><IcX tamanho={16} /></button>
          </div>
        </div>
      )}
      <div className="rodizio-dias">
        {d.dias.map((x) => (
          <section key={x.slot} className={`rodizio-dia ${x.slot === d.slot_hoje ? 'hoje' : ''}`} data-testid={`rodizio-dia-${x.slot}`}>
            <header>
              <span className="font-semibold first-letter:uppercase">{x.nome}</span>
              <span className="text-xs text-muted">{x.slot === d.slot_hoje ? 'hoje · ' : ''}<b className="num">{x.total}</b></span>
            </header>
            <div className="rodizio-chips">
              {d.veiculos.filter((v) => v.slot === x.slot).map((v) => (
                <button key={v.veiculo_id} type="button" className={`rodizio-chip s-${v.situacao}`} aria-pressed={movendo?.veiculo_id === v.veiculo_id}
                  onClick={() => setMovendo(v)}
                  title={`${TIPO_LABEL[v.tipo]} · ${SITUACAO[v.situacao]}${v.ultima ? ` · última: ${formatDataBR(v.ultima)}` : ' · nunca conferido'}`}
                  data-testid={`rodizio-veiculo-${v.numero_ordem}`}
                >{v.numero_ordem}</button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <p className="rodizio-legenda text-xs text-muted">
        <span className="rodizio-ponto s-feito" /> conferido hoje <span className="rodizio-ponto s-hoje" /> pedido hoje <span className="rodizio-ponto s-atrasado" /> atrasado <span className="rodizio-ponto s-em_dia" /> em dia. Toque no número para mudar o dia.
      </p>
    </div>
  );
}
