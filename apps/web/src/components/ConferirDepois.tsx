import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { pedeFotoExtra, type CampoExtra } from '@cbh/shared';
import { api, ApiError, mensagemErro } from '../lib/api';
import type { ItemQuadro } from '../lib/tipos';
import { FotoExtra } from './CamposExtras';
import { IcCheck } from './Icones';
import { useToast } from './Toast';

/**
 * Veículo já abastecido com a conferência no "Não" (ex.: esperar esfriar para olhar a água):
 * na volta, um toque registra o "Sim" (com a foto, se o campo exige).
 */
export function ConferirDepois({ item, campo, aoConcluir }: { item: ItemQuadro; campo: CampoExtra; aoConcluir: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [foto, setFoto] = useState<Blob | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const pedeFoto = pedeFotoExtra(campo);
  const m = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('campo', campo.id);
      if (foto) fd.append('foto', foto, `${campo.id}.jpg`);
      return api(`/api/abastecimentos/${item.abastecimento_id}/conferir`, { method: 'POST', body: fd });
    },
    onSuccess: () => {
      toast(`${item.numero_ordem} · ${campo.rotulo}: Sim`, 'sucesso');
      qc.invalidateQueries();
      aoConcluir();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.codigo === 'CONFLITO') {
        toast(e.message, 'info');
        qc.invalidateQueries();
        aoConcluir();
        return;
      }
      setErro(mensagemErro(e));
    },
  });
  const confirmar = () => {
    if (pedeFoto && !foto) return setErro('Tire a foto para comprovar.');
    setErro(null);
    m.mutate();
  };
  return (
    <section className="conferir-depois" data-testid={`conferir-depois-${campo.id}`}>
      <div>
        <h3 className="font-bold text-lg">{campo.rotulo}</h3>
        <p className="text-sm text-muted">Ficou para depois no lançamento. Confira no veículo e marque aqui.</p>
      </div>
      {pedeFoto && <FotoExtra id={`conferir-${campo.id}`} campo={campo.id} rotulo="Foto para comprovar" blob={foto} atual={null} erro={!!erro && !foto} set={(b) => { setFoto(b); setErro(null); }} />}
      {erro && <p className="campo-erro" role="alert">{erro}</p>}
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={m.isPending} onClick={confirmar} data-testid={`conferir-sim-${campo.id}`}><IcCheck /> {m.isPending ? 'Salvando…' : 'Sim, conferi agora'}</button>
    </section>
  );
}
