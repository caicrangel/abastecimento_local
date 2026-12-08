import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatDataBR } from '@cbh/shared';
import { api, mensagemErro } from '../lib/api';
import { IcDesfazer } from './Icones';
import { Sheet } from './Sheet';
import { useToast } from './Toast';

/** Reabre um movimento fechado (abastecedor: o último, se ele iniciou ou fechou; admin: qualquer um). */
export function ReabrirMovimento({ movimentoId, data }: { movimentoId: string; data: string }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const m = useMutation({
    mutationFn: () => api(`/api/movimentos/${movimentoId}/reabrir`, { method: 'POST', json: { justificativa: motivo.trim() } }),
    onSuccess: () => {
      toast('Movimento reaberto: está no Painel. Toque num veículo para corrigir e feche de novo ao terminar.', 'sucesso');
      setAberto(false);
      setMotivo('');
      qc.invalidateQueries();
      nav('/');
    },
    onError: (err) => toast(mensagemErro(err), 'erro'),
  });
  const sugestoes = ['Corrigir um lançamento', 'Veículo chegou depois', 'Marcação errada'];
  return (
    <>
      <button className="btn btn-soft" onClick={() => setAberto(true)} data-testid="btn-reabrir-plantao"><IcDesfazer tamanho={18} /> Reabrir movimento</button>
      <Sheet aberto={aberto} aoFechar={() => setAberto(false)} titulo={`Reabrir o movimento de ${formatDataBR(data)}?`} id="reabrir-plantao">
        <form className="flex flex-col gap-3" onSubmit={(ev) => { ev.preventDefault(); if (motivo.trim().length >= 3) m.mutate(); }}>
          <p className="text-sm text-muted">O movimento volta a ficar aberto para lançar, corrigir ou desfazer marcações. Feche de novo quando terminar.</p>
          <label className="campo-label" htmlFor="motivo-reabrir">Motivo</label>
          <div className="flex flex-wrap gap-2">
            {sugestoes.map((t) => <button key={t} type="button" className="chip" aria-pressed={motivo === t} onClick={() => setMotivo(t)}>{t}</button>)}
          </div>
          <textarea id="motivo-reabrir" className="input" rows={2} maxLength={500} value={motivo} onChange={(ev) => setMotivo(ev.target.value)} placeholder="Ex.: corrigir o diesel do 30123" data-testid="motivo-reabrir" />
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost flex-1" onClick={() => setAberto(false)}>Cancelar</button>
            <button className="btn btn-primary flex-1" disabled={motivo.trim().length < 3 || m.isPending} data-testid="confirmar-reabrir">Reabrir</button>
          </div>
        </form>
      </Sheet>
    </>
  );
}
