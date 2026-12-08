import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { formatDataBR, formatDataHoraBR } from '@cbh/shared';
import { api } from '../lib/api';
import { useApp } from '../lib/contexto';
import type { ItemQuadro, MovimentoFechado, ResumoMovimento, ResumoQuadro } from '../lib/tipos';
import { AcoesVeiculo } from '../components/AcoesVeiculo';
import { IcCadeado, IcSeta, IcVoltar } from '../components/Icones';
import { Progresso } from '../components/Progresso';
import { LegendaQuadro, Quadro } from '../components/Quadro';
import { ReabrirMovimento } from '../components/ReabrirMovimento';
import { Carregando } from './PainelAbastecedor';

/** Aba Movimentos: os movimentos fechados. Quem iniciou ou fechou reabre o último; os demais só consultam. */
export function Movimentos() {
  const { id } = useParams();
  const lista = useQuery({ queryKey: ['movimentos-fechados'], queryFn: () => api<MovimentoFechado[]>('/api/movimentos/fechados') });
  if (id) return <DetalheMovimento id={id} item={lista.data?.find((m) => m.id === id)} />;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold">Movimentos fechados</h1>
        <p className="text-sm text-muted">Toque num movimento para ver o quadro. Quem iniciou ou fechou pode reabrir o último para corrigir; os outros, só o administrador.</p>
      </div>
      {lista.isLoading ? (
        <Carregando />
      ) : !lista.data?.length ? (
        <p className="text-muted card card-pad">Nenhum movimento fechado ainda.</p>
      ) : (
        <ul className="card divide-y divide-[var(--border)]" data-testid="lista-movimentos">
          {lista.data.map((m) => (
            <li key={m.id}>
              <Link to={`/movimentos/${m.id}`} className="flex items-center gap-3 p-3 min-h-16 hover:bg-surface-2" data-testid="item-movimento">
                <span className="num text-2xl w-20 shrink-0">{formatDataBR(m.data_referencia)}</span>
                <div className="flex-1 min-w-0 text-sm">
                  <p className="truncate">
                    <b>{m.abastecidos}</b> abastecidos · <b className={m.nao_abastecidos ? 'text-bad' : ''}>{m.nao_abastecidos}</b> não abastecidos
                  </p>
                  <p className="text-muted truncate">
                    Iniciou {m.aberto_por_nome} · fechou {m.fechado_por_nome ?? '—'}{m.fechado_em ? ` em ${formatDataHoraBR(m.fechado_em)}` : ''}
                  </p>
                </div>
                {m.pode_reabrir ? <span className="pill pill-ok shrink-0">pode reabrir</span> : m.meu ? null : <IcCadeado className="text-muted shrink-0" tamanho={18} />}
                <IcSeta className="text-muted shrink-0" tamanho={18} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DetalheMovimento({ id, item }: { id: string; item?: MovimentoFechado }) {
  const { config } = useApp();
  const det = useQuery({ queryKey: ['movimento', id], queryFn: () => api<{ movimento: ResumoMovimento; quadro: { itens: ItemQuadro[]; resumo: ResumoQuadro } }>(`/api/movimentos/${id}`) });
  const [ativo, setAtivo] = useState<ItemQuadro | null>(null);
  const itens = useMemo(() => (det.data?.quadro.itens ?? []).filter((i) => i.na_lista || config.aparencia.mostrar_maquinas_no_quadro), [det.data, config.aparencia.mostrar_maquinas_no_quadro]);
  if (det.isLoading || !det.data) return <Carregando />;
  const m = det.data.movimento;
  const aberto = m.status === 'ABERTO';
  return (
    <div className="flex flex-col gap-4" data-testid="detalhe-movimento">
      <Link to="/movimentos" className="btn btn-ghost btn-sm self-start !px-2"><IcVoltar tamanho={18} /> Movimentos</Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold">Movimento de <span className="num text-[1.2em]">{formatDataBR(m.data_referencia)}</span></h1>
        <span className={`pill ${aberto ? 'pill-ok' : 'pill-muted'}`}>{aberto ? 'Aberto' : 'Fechado'}</span>
      </div>
      <p className="text-sm text-muted">
        Iniciado por <b className="text-fg">{m.aberto_por_nome}</b> em {formatDataHoraBR(m.aberto_em)}
        {m.fechado_em && <> · fechado por <b className="text-fg">{m.fechado_por_nome ?? '—'}</b> em {formatDataHoraBR(m.fechado_em)}</>}
      </p>
      <Progresso r={det.data.quadro.resumo} />
      {!aberto && (
        <div className="flex flex-wrap items-center gap-3">
          {item?.pode_reabrir ? (
            <>
              <p className="text-sm text-muted flex-1 min-w-56">Você iniciou ou fechou este movimento: dá para reabrir para corrigir (ele volta para o Painel). Feche de novo ao terminar.</p>
              <ReabrirMovimento movimentoId={m.id} data={m.data_referencia} />
            </>
          ) : (
            <p className="text-sm text-muted flex items-center gap-2" data-testid="so-leitura"><IcCadeado tamanho={16} /> Só leitura. {item?.meu ? 'Só o último movimento pode ser reaberto (e com nenhum outro aberto); para este, peça ao administrador.' : 'Para corrigir, fale com quem iniciou ou fechou, ou com o administrador.'}</p>
          )}
        </div>
      )}
      <section className="card card-pad !p-2.5 tab:!p-[var(--pad)]">
        <Quadro itens={itens} aoTocar={(i) => setAtivo(i)} />
        <LegendaQuadro />
      </section>
      {ativo && <AcoesVeiculo key={ativo.veiculo_id} item={ativo} movimentoId={m.id} movimentoAberto={false} origem="movimentos" aoFechar={() => setAtivo(null)} />}
    </div>
  );
}
