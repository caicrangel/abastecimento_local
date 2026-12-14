import { useEffect, useState } from 'react';
import { CabecalhoPagina, TituloSecao } from '../components/Pagina';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatHoraBR, formatInteiro, formatLitros } from '@cbh/shared';
import { api, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import { useEstado } from '../lib/dados';
import type { Abastecimento } from '../lib/tipos';
import { DetalheAbastecimento } from '../components/DetalheAbastecimento';
import { IcCadeado, IcDesfazer, IcLapis } from '../components/Icones';
import { useToast } from '../components/Toast';

interface Resp {
  janela_correcao_min: number;
  abastecimentos: Abastecimento[];
  nao_abastecidos: { veiculo_id: string; movimento_id: string; numero_ordem: string; motivo: string; observacao: string | null; ciencia_em: string; lote_id: string | null }[];
}

/** T11 — Meus lançamentos no movimento. */
export function MeusLancamentos({ embutido = false }: { embutido?: boolean }) {
  const { config } = useApp();
  const cs = config.campos_sistema;
  const estado = useEstado();
  const qc = useQueryClient();
  const toast = useToast();
  const [aberto, setAberto] = useState<string | null>(null);
  const [, forcar] = useState(0);
  const q = useQuery({
    queryKey: ['meus'],
    queryFn: () => api<Resp>('/api/abastecimentos?usuario=me'),
    refetchInterval: config.intervalo_atualizacao_s * 1000,
  });
  // relógio para o cadeado aparecer quando a janela expira
  useEffect(() => {
    const t = setInterval(() => forcar((n) => n + 1), 20_000);
    return () => clearInterval(t);
  }, []);

  const desfazer = useMutation({
    mutationFn: (x: { mov: string; v: string }) => api(`/api/movimentos/${x.mov}/veiculos/${x.v}`, { method: 'PATCH', json: { situacao: 'PENDENTE' } }),
    onSuccess: () => {
      toast('Marcação desfeita: voltou para pendente', 'info');
      qc.invalidateQueries();
    },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });

  const lista = q.data?.abastecimentos ?? [];
  const janela = q.data?.janela_correcao_min ?? config.janela_correcao_min;
  const noPlantao = !!estado.data?.corrige_no_plantao;
  const dentro = (iso: string) => noPlantao || (Date.now() - new Date(iso).getTime()) / 60_000 <= janela;
  const aberto_ = estado.data?.movimento?.status === 'ABERTO';
  const totDiesel = lista.reduce((s, a) => s + (a.diesel_l ?? 0), 0);
  const totArla = lista.reduce((s, a) => s + (a.arla_l ?? 0), 0);

  return (
    <div className={embutido ? 'flex flex-col gap-3' : 'pagina max-w-[880px]'}>
      {embutido ? (
        <TituloSecao titulo="Meus lançamentos" aside={lista.length ? `${lista.length} no movimento` : undefined} />
      ) : (
        <CabecalhoPagina titulo="Meus lançamentos" sub={`Seus lançamentos no movimento atual. Dá para corrigir ou desfazer por até ${janela} min depois de salvar; depois, só o administrador.`} />
      )}
      {!embutido && (
        <dl className="grid grid-cols-3 gap-2">
          <div className="kpi"><dd className="kpi-v">{lista.length}</dd><dt className="kpi-k">lançamentos</dt></div>
          <div className="kpi"><dd className="kpi-v">{formatLitros(totDiesel)}</dd><dt className="kpi-k">diesel (L)</dt></div>
          <div className="kpi"><dd className="kpi-v">{formatLitros(totArla)}</dd><dt className="kpi-k">ARLA (L)</dt></div>
        </dl>
      )}

      {q.isLoading ? (
        <div className="skeleton h-40" />
      ) : !lista.length ? (
        <p className="card vazio"><b>Nenhum lançamento seu neste movimento.</b>Os veículos que você lançar no Painel aparecem aqui.</p>
      ) : (
        <ul className="card overflow-hidden divide-y divide-[var(--border)]" data-testid="meus-lista">
          {(embutido ? lista.slice(0, 5) : lista).map((a) => {
            const pode = aberto_ && dentro(a.registrado_em);
            return (
              <li key={a.id} className="flex items-center gap-3 px-[var(--pad)] py-3">
                {a.tem_foto ? (
                  <img src={`/api/fotos/${a.id}?thumb=1`} alt="" className="w-14 h-14 rounded-[var(--r-sm)] object-cover bg-surface-2 shrink-0" loading="lazy" />
                ) : (
                  <div className="w-14 h-14 rounded-[var(--r-sm)] bg-surface-2 shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="flex items-baseline gap-2"><span className="num text-2xl">{a.numero_ordem}</span> <span className="text-sm text-muted">{formatHoraBR(a.registrado_em)}</span>{!!a.a_concluir?.length && <span className="pill pill-conc">falta concluir</span>}</p>
                  <p className="text-sm text-muted truncate">
                    {[
                      (a.usa_diesel ?? true) && <span key="d">{cs.diesel.rotulo} <b className="text-fg">{a.diesel_l !== null ? formatLitros(a.diesel_l) : '—'}</b></span>,
                      a.usa_arla && <span key="a">{cs.arla.rotulo} <b className="text-fg">{a.arla_l !== null ? formatLitros(a.arla_l) : '—'}</b></span>,
                      a.usa_roleta && <span key="r">{cs.roleta.rotulo} <b className="text-fg">{a.roleta !== null ? formatInteiro(a.roleta) : a.roleta_nao_lida_motivo ? 'não lida' : '—'}</b></span>,
                    ].filter(Boolean).flatMap((el, i) => (i ? [' · ', el] : [el]))}
                  </p>
                </div>
                {pode ? (
                  <button className="btn btn-soft btn-sm" onClick={() => setAberto(a.id)}><IcLapis tamanho={18} /> Corrigir</button>
                ) : (
                  <button className="btn btn-ghost btn-sm !px-2.5" onClick={() => setAberto(a.id)} aria-label={`Ver ${a.numero_ordem} (correção só pelo admin)`}><IcCadeado tamanho={18} /></button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {embutido && lista.length > 5 && (
        <Link to="/meus" className="btn btn-ghost btn-block" data-testid="ver-todos-meus">Ver todos os {lista.length} lançamentos</Link>
      )}

      {!!q.data?.nao_abastecidos.length && (
        <section>
          <TituloSecao titulo="Você marcou como não abastecido" />
          <ul className="card overflow-hidden divide-y divide-[var(--border)]">
            {q.data.nao_abastecidos.map((n) => (
              <li key={n.veiculo_id} className="flex items-center gap-3 px-[var(--pad)] py-3">
                <span className="num text-2xl w-[4.5rem] shrink-0">{n.numero_ordem}</span>
                <div className="flex-1 min-w-0 text-sm">
                  <p className="font-semibold"><span className="pill pill-bad mr-1.5">não abastecido</span>{n.motivo}</p>
                  <p className="text-muted">{formatHoraBR(n.ciencia_em)}{n.lote_id ? ' · em lote' : ''}{n.observacao ? ` · ${n.observacao}` : ''}</p>
                </div>
                {aberto_ && dentro(n.ciencia_em) ? (
                  <button className="btn btn-ghost btn-sm" disabled={desfazer.isPending} onClick={() => desfazer.mutate({ mov: n.movimento_id, v: n.veiculo_id })}><IcDesfazer tamanho={18} /> Desfazer</button>
                ) : (
                  <IcCadeado className="text-muted" />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {embutido && <p className="text-sm text-muted">Você pode corrigir ou desfazer por até {janela} min depois de salvar. Depois disso, só o administrador.</p>}
      {aberto && <DetalheAbastecimento id={aberto} aoFechar={() => setAberto(null)} navegacao={{ ids: lista.map((x) => x.id), ir: setAberto }} />}
    </div>
  );
}
