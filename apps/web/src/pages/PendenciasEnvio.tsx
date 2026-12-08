import { formatHoraBR } from '@cbh/shared';
import { CabecalhoPagina } from '../components/Pagina';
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
    <div className="pagina max-w-[720px]">
      <CabecalhoPagina
        titulo="Pendências de envio"
        sub="Lançamentos feitos sem conexão ficam guardados neste aparelho (com a foto) e são reenviados sozinhos quando a rede volta. Não use o navegador em modo anônimo."
        acoes={itens.length ? <button className="btn btn-primary" onClick={tentar}><IcEnvio /> Tentar enviar agora</button> : undefined}
      />
      {!itens.length ? (
        <p className="card vazio"><b>Nada aguardando envio.</b>Tudo o que foi lançado neste aparelho já chegou ao servidor.</p>
      ) : (
        <>
          <ul className="card overflow-hidden divide-y divide-[var(--border)]">
            {itens.map((i) => (
              <li key={i.client_uuid} className="px-[var(--pad)] py-3 flex items-center gap-3">
                <span className="num text-2xl w-[4.5rem] shrink-0">{i.numero_ordem}</span>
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
