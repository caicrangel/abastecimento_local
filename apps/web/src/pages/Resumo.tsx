import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatDataBR, formatHoraBR, formatInteiro, formatLitros, formatPct } from '@cbh/shared';
import { api } from '../lib/api';
import { useApp } from '../lib/contexto';
import { Carregando } from './PainelAbastecedor';
import { MeusLancamentos } from './MeusLancamentos';
import { CabecalhoPagina, TituloSecao } from '../components/Pagina';
import { Progresso } from '../components/Progresso';
import { IcAlerta, IcCheck, IcRelogio } from '../components/Icones';

interface Operacional {
  movimento: { data_referencia: string; status: 'ABERTO' | 'FECHADO'; aberto_por_nome: string; aberto_em: string; fechado_em: string | null; fechado_por_nome: string | null; atrasado: boolean } | null;
  progresso: { total: number; abastecidos: number; nao_abastecidos: number; pendentes: number; pct: number; ritmo_hora: number; previsao_termino: string | null } | null;
  eu: { lancamentos: number; diesel_l: number; arla_l: number; nao_abastecidos_marcados: number; ritmo_hora: number; primeiro_em: string | null; ultimo_em: string | null; parte_pct: number } | null;
  equipe: { nome: string; lancamentos: number; eu: boolean }[];
  por_hora: { rotulo: string; total: number; meus: number }[];
  prioridades: { diarios_pendentes: string[]; seguidos_sem_abastecer: { numero_ordem: string; movimentos: number }[]; at: { numero_ordem: string; dias: number | null }[] } | null;
  noites: { data_referencia: string; total: number; abastecidos: number; nao_abastecidos: number; meus: number; meu_diesel_l: number }[];
}

/** Aba "Resumo" do abastecedor: painel operacional só informativo (o trabalho é feito no Painel). */
export function Resumo() {
  const { config, usuario } = useApp();
  const q = useQuery({
    queryKey: ['operacional'],
    queryFn: () => api<Operacional>('/api/dashboard/operacional'),
    refetchInterval: config.intervalo_atualizacao_s * 1000 * 2,
  });
  const d = q.data;
  if (!d) return <Carregando />;
  const mov = d.movimento;
  const aberto = mov?.status === 'ABERTO';
  const p = d.prioridades;
  const temPrioridade = !!p && aberto && (p.diarios_pendentes.length + p.seguidos_sem_abastecer.length + p.at.length > 0);

  return (
    <div className="pagina" data-testid="resumo">
      <CabecalhoPagina
        titulo={<>Resumo da noite{mov && <span className="num text-muted font-semibold">{formatDataBR(mov.data_referencia)}</span>}{mov && <span className={`pill ${aberto ? 'pill-ok' : 'pill-muted'}`}>{aberto ? 'Em andamento' : 'Fechado'}{mov.atrasado ? ' · há mais de 24 h' : ''}</span>}</>}
        sub="Acompanhe o andamento da equipe e a sua parte. Os lançamentos são feitos no Painel."
      />

      {!mov || !d.progresso || !d.eu ? (
        <div className="card card-pad text-muted">Ainda não há movimento. Abra o movimento no Painel para começar a noite.</div>
      ) : (
        <div className="grid gap-4 tab:grid-cols-2 items-start">
          {/* noite da equipe */}
          <Cartao titulo="Noite da equipe" classe="tab:col-span-2">
            <Progresso r={d.progresso} compacto />
            <dl className="grid grid-cols-2 tab:grid-cols-4 gap-2 mt-3">
              <Tile rotulo="conferidos" valor={formatPct(d.progresso.pct, 0)} />
              <Tile rotulo="faltam" valor={formatInteiro(d.progresso.pendentes)} destaque={d.progresso.pendentes > 0 && aberto ? 'warn' : undefined} />
              <Tile rotulo="lançamentos / hora" valor={formatInteiro(d.progresso.ritmo_hora)} />
              <Tile rotulo={aberto ? 'previsão de término' : 'fechado às'} valor={aberto ? (d.progresso.previsao_termino ? formatHoraBR(d.progresso.previsao_termino) : d.progresso.pendentes ? '—' : 'pronto') : mov.fechado_em ? formatHoraBR(mov.fechado_em) : '—'} />
            </dl>
            <p className="text-sm text-muted mt-2">Aberto por {mov.aberto_por_nome} às {formatHoraBR(mov.aberto_em)}{mov.fechado_por_nome ? ` · fechado por ${mov.fechado_por_nome}` : ''}</p>
          </Cartao>

          {/* minha noite */}
          <Cartao titulo={`Minha noite · ${usuario?.nome.split(' ')[0] ?? ''}`}>
            <dl className="grid grid-cols-3 gap-2">
              <Tile rotulo="lançamentos" valor={formatInteiro(d.eu.lancamentos)} grande />
              <Tile rotulo="diesel (L)" valor={formatLitros(d.eu.diesel_l)} grande />
              <Tile rotulo="ARLA (L)" valor={formatLitros(d.eu.arla_l)} grande />
              <Tile rotulo="não abast. marcados" valor={formatInteiro(d.eu.nao_abastecidos_marcados)} />
              <Tile rotulo="meus / hora" valor={formatInteiro(d.eu.ritmo_hora)} />
              <Tile rotulo="da equipe" valor={formatPct(d.eu.parte_pct, 0)} />
            </dl>
            {d.eu.primeiro_em && (
              <p className="text-sm text-muted mt-2 flex items-center gap-1.5">
                <IcRelogio tamanho={16} /> Primeiro às {formatHoraBR(d.eu.primeiro_em)} · último às {formatHoraBR(d.eu.ultimo_em!)}
              </p>
            )}
          </Cartao>

          {/* prioridades */}
          <Cartao titulo="Prioridades entre os que faltam">
            {!aberto ? (
              <p className="text-muted">Movimento fechado.</p>
            ) : !temPrioridade ? (
              <p className="text-ok font-semibold flex items-center gap-2"><IcCheck /> Nenhuma prioridade pendente.</p>
            ) : (
              <div className="flex flex-col gap-3" data-testid="prioridades">
                <Lista icone="bad" titulo="Diário obrigatório (600 L)" itens={p!.diarios_pendentes.map((n) => ({ n }))} />
                <Lista icone="warn" titulo="Vários movimentos sem abastecer" itens={p!.seguidos_sem_abastecer.map((s) => ({ n: s.numero_ordem, extra: `${s.movimentos} mov.` }))} />
                <Lista icone="warn" titulo="Muitos dias sem abastecer (AT)" itens={p!.at.map((a) => ({ n: a.numero_ordem, extra: a.dias !== null ? `${a.dias} d` : undefined }))} />
              </div>
            )}
          </Cartao>

          {/* por hora */}
          <Cartao titulo="Lançamentos por hora">
            <PorHora dados={d.por_hora} />
          </Cartao>

          {/* equipe */}
          <Cartao titulo="Equipe nesta noite">
            {!d.equipe.length ? <p className="text-muted">Nenhum lançamento ainda.</p> : (
              <ul className="flex flex-col gap-2.5">
                {d.equipe.map((e) => {
                  const max = d.equipe[0].lancamentos || 1;
                  return (
                    <li key={e.nome} className="grid grid-cols-[minmax(0,9.5rem)_1fr_auto] items-center gap-3" title={`${e.nome}: ${e.lancamentos} lançamento(s)`}>
                      <span className={`truncate ${e.eu ? 'font-bold' : ''}`}>{e.eu ? 'Você' : e.nome}</span>
                      <span className="h-3 rounded-full bg-surface-2 overflow-hidden">
                        <span className={`block h-full rounded-full ${e.eu ? 'bg-accent' : 'bg-[var(--muted)]'}`} style={{ width: `${(e.lancamentos / max) * 100}%` }} />
                      </span>
                      <span className="num text-lg w-8 text-right">{e.lancamentos}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Cartao>
        </div>
      )}

      {/* últimas noites */}
      {d.noites.length > 0 && (
        <Cartao titulo="Últimas noites">
          <ul className="flex flex-col divide-y divide-[var(--border)]" data-testid="ultimas-noites">
            {d.noites.map((n) => {
              const pct = (x: number) => (n.total ? (x / n.total) * 100 : 0);
              return (
                <li key={n.data_referencia} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 py-2" title={`${n.abastecidos} abastecidos, ${n.nao_abastecidos} não abastecidos de ${n.total}`}>
                  <span className="num text-lg">{formatDataBR(n.data_referencia)}</span>
                  <span className="flex flex-col gap-1 min-w-0">
                    <span className="barra !h-2.5"><span className="ok" style={{ width: `${pct(n.abastecidos)}%` }} /><span className="bad" style={{ width: `${pct(n.nao_abastecidos)}%` }} /></span>
                    <span className="text-xs text-muted">{n.abastecidos}/{n.total} abastecidos{n.nao_abastecidos ? ` · ${n.nao_abastecidos} não` : ''}</span>
                  </span>
                  <span className="text-right text-sm"><b className="num text-lg">{n.meus}</b> <span className="text-muted">meus</span></span>
                </li>
              );
            })}
          </ul>
        </Cartao>
      )}

      {mov && <MeusLancamentos embutido />}
    </div>
  );
}

function Cartao({ titulo, children, classe = '' }: { titulo: string; children: ReactNode; classe?: string }) {
  return (
    <section className={`card card-pad ${classe}`}>
      <TituloSecao titulo={titulo} />
      {children}
    </section>
  );
}

function Tile({ rotulo, valor, grande, destaque }: { rotulo: string; valor: string; grande?: boolean; destaque?: 'warn' }) {
  return (
    <div className={`flex flex-col-reverse bg-surface-2 rounded-[var(--r-sm)] px-3 py-2.5 ${destaque === 'warn' ? 'ring-2 ring-[var(--warn)]' : ''}`}>
      <dt className="kpi-k first-letter:uppercase">{rotulo}</dt>
      <dd className={`kpi-v ${grande ? '!text-3xl' : ''}`}>{valor}</dd>
    </div>
  );
}

function Lista({ titulo, itens, icone }: { titulo: string; itens: { n: string; extra?: string }[]; icone: 'bad' | 'warn' }) {
  if (!itens.length) return null;
  return (
    <div>
      <p className="font-semibold text-sm flex items-center gap-1.5 mb-1.5">
        <IcAlerta tamanho={18} className={icone === 'bad' ? 'text-bad' : 'text-warn'} /> {titulo} <span className="text-muted font-normal">({itens.length})</span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        {itens.map((i) => (
          <span key={i.n} className="inline-flex items-baseline gap-1 rounded-[var(--r-sm)] border border-line px-2 py-1">
            <span className="num text-lg leading-none">{i.n}</span>
            {i.extra && <span className="text-xs text-muted">{i.extra}</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Barras por hora: equipe (cinza) com a minha parte (destaque) sobreposta na base. */
function PorHora({ dados }: { dados: { rotulo: string; total: number; meus: number }[] }) {
  const max = Math.max(1, ...dados.map((d) => d.total));
  if (!dados.some((d) => d.total)) return <p className="text-muted">Nenhum lançamento ainda.</p>;
  return (
    <div>
      <div className="flex items-end gap-[2px] h-36" role="img" aria-label="Lançamentos por hora: equipe e meus">
        {dados.map((d) => (
          <div key={d.rotulo} className="flex-1 flex flex-col items-center justify-end h-full min-w-0 group" title={`${d.rotulo}h — equipe ${d.total}, meus ${d.meus}`}>
            <span className="text-[0.68rem] font-semibold num mb-0.5 opacity-80">{d.total || ''}</span>
            <div className="w-full flex flex-col justify-end rounded-t-[4px] overflow-hidden bg-[color-mix(in_srgb,var(--muted)_45%,transparent)] group-hover:brightness-110" style={{ height: `${(d.total / max) * 100}%`, minHeight: d.total ? 3 : 0 }}>
              <div className="w-full bg-accent" style={{ height: d.total ? `${(d.meus / d.total) * 100}%` : 0 }} />
            </div>
            <span className="text-[0.65rem] text-muted mt-1">{d.rotulo}</span>
          </div>
        ))}
      </div>
      <div className="flex gap-4 text-xs text-muted mt-2">
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-accent" /> meus</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-[color-mix(in_srgb,var(--muted)_45%,transparent)]" /> resto da equipe</span>
      </div>
    </div>
  );
}
