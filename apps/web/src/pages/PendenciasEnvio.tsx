import { formatHoraBR } from '@cbh/shared';
import { useQueryClient } from '@tanstack/react-query';
import { fila, processarFila } from '../lib/fila';
import { useFila } from '../components/Shell';
import { useToast } from '../components/Toast';
import { useApp } from '../lib/contexto';
import { IcEnvio, IcLixo } from '../components/Icones';

/** Fila local de lançamentos aguardando envio (rede instável). */
export function PendenciasEnvio() {
  const itens = useFila();
  const { usuario } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const tentar = async () => {
    await processarFila(usuario?.id ?? '', true, (i) => toast(`${i.numero_ordem} enviado`, 'sucesso'));
    qc.invalidateQueries();
  };
  return (
    <div className="flex flex-col gap-4 max-w-[640px]">
      <h1 className="text-2xl font-bold">Pendências de envio</h1>
      <p className="text-muted">Lançamentos feitos sem conexão ficam guardados neste aparelho (com a foto) e são reenviados sozinhos quando a rede volta. Não feche o navegador em modo anônimo.</p>
      {!itens.length ? (
        <p className="card card-pad">Nada aguardando envio. ✔</p>
      ) : (
        <>
          <button className="btn btn-primary" onClick={tentar}><IcEnvio /> Tentar enviar agora</button>
          <ul className="card divide-y divide-[var(--border)]">
            {itens.map((i) => (
              <li key={i.client_uuid} className="p-3 flex items-center gap-3">
                <span className="num text-2xl w-20">{i.numero_ordem}</span>
                <div className="flex-1 text-sm min-w-0">
                  <p className={i.status === 'nao_aceito' ? 'font-bold text-bad' : 'font-semibold'}>{i.status === 'nao_aceito' ? 'Não aceito pelo servidor' : `Aguardando envio · ${i.tentativas} tentativa(s)`}</p>
                  <p className="text-muted truncate">Feito às {formatHoraBR(new Date(i.criado_em))}{i.erro ? ` · ${i.erro}` : ''}</p>
                </div>
                <button className="btn btn-ghost btn-sm !px-2" aria-label="Descartar" onClick={() => { if (confirm(`Descartar o lançamento do ${i.numero_ordem} guardado no aparelho?`)) void fila.remover(i.client_uuid); }}><IcLixo /></button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
