import { useState, type ReactNode } from 'react';
import { CabecalhoPagina, TituloSecao } from '../components/Pagina';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FLAG_LABEL, formatDataBR, formatHoraBR, formatInteiro, formatLitros, formatPct, type Flag } from '@cbh/shared';
import { api } from '../lib/api';
import { useApp } from '../lib/contexto';
import type { ItemQuadro, ResumoMovimento, ResumoQuadro } from '../lib/tipos';
import { AcoesVeiculo } from '../components/AcoesVeiculo';
import { Sheet } from '../components/Sheet';
import { DetalheAbastecimento } from '../components/DetalheAbastecimento';
import { IcAlerta, IcCheck, IcSeta } from '../components/Icones';
import { Progresso } from '../components/Progresso';
import { LegendaQuadro, Quadro } from '../components/Quadro';

interface Ind {
  diesel_l: number;
  arla_l: number;
  arla_pct: number | null;
  passageiros: number;
  diesel_medio: number | null;
  passageiros_por_veiculo: number | null;
}
interface Dash {
  movimento: ResumoMovimento | null;
  progresso: { total: number; abastecidos: number; nao_abastecidos: number; pendentes: number; pct: number; ritmo_hora: number; previsao_termino: string | null; fora_da_lista: number; a_concluir?: number } | null;
  indicadores: Ind | null;
  comparacao: (Ind & { movimentos: number }) | null;
  alertas: Alerta[];
  por_hora: { hora: number; rotulo: string; quantidade: number }[];
  por_abastecedor: { nome: string; lancamentos: number; diesel_l: number; arla_l: number }[];
  ultimos: { id: string; numero_ordem: string; abastecedor: string; registrado_em: string; diesel_l: number; arla_l: number | null; tem_foto: boolean; flags: string[] }[];
  quadro: { itens: ItemQuadro[]; resumo: ResumoQuadro } | null;
}

type TipoColuna = 'texto' | 'inteiro' | 'decimal' | 'data' | 'hora';
interface Alerta {
  nivel: 'critico' | 'atencao';
  tipo: string;
  titulo: string;
  detalhe?: string;
  veiculos?: string[];
  /** tabela que abre ao tocar no alerta */
  detalhamento?: {
    colunas: { campo: string; titulo: string; tipo: TipoColuna }[];
    linhas: (Record<string, string | number | null> & { veiculo_id: string; abastecimento_id: string | null })[];
  };
}

const ZONA: Record<string, 'topo' | 'principal' | 'lateral'> = {
  progresso: 'topo',
  indicadores: 'topo',
  quadro: 'principal',
  por_hora: 'principal',
  ultimos: 'principal',
  alertas: 'lateral',
  por_abastecedor: 'lateral',
};

/** T20 — Painel do admin (dashboard do movimento). */
export function PainelAdmin() {
  const { config } = useApp();
  const [params, setParams] = useSearchParams();
  const movSel = params.get('movimento') ?? '';
  const movs = useQuery({ queryKey: ['dash-movs'], queryFn: () => api<{ id: string; data_referencia: string; status: string }[]>('/api/dashboard/movimentos') });
  const q = useQuery({
    queryKey: ['dashboard', movSel],
    queryFn: () => api<Dash>(`/api/dashboard${movSel ? `?movimento=${movSel}` : ''}`),
    refetchInterval: config.intervalo_atualizacao_s * 1000,
  });
  const [ativo, setAtivo] = useState<ItemQuadro | null>(null);
  const [detalhe, setDetalhe] = useState<string | null>(null);
  /** lançamentos por onde as setas do detalhe passam (últimos lançamentos ou as linhas de um alerta) */
  const [navIds, setNavIds] = useState<string[] | null>(null);
  /** alerta aberto no detalhamento (pelo índice; a lista se atualiza sozinha) */
  const [alertaAberto, setAlertaAberto] = useState<{ tipo: string; titulo: string } | null>(null);
  const d = q.data;

  if (q.isLoading || !d) return <div className="grid gap-4"><div className="skeleton h-10 w-60" /><div className="skeleton h-72" /></div>;
  const mov = d.movimento;
  const aberto = mov?.status === 'ABERTO';
  // o alerta pode mudar de tamanho na atualização automática: acha pelo tipo e, se houver dois do mesmo tipo, pelo título
  const alertaAtual = alertaAberto ? d.alertas.find((a) => a.tipo === alertaAberto.tipo && a.titulo === alertaAberto.titulo) ?? d.alertas.find((a) => a.tipo === alertaAberto.tipo) ?? null : null;
  const ativoAtual = ativo ? d.quadro?.itens.find((i) => i.veiculo_id === ativo.veiculo_id) ?? ativo : null;

  const blocos: Record<string, ReactNode> = {
    quadro: d.quadro && mov && (
      <Bloco titulo="Quadro da frota" key="quadro" extra={<span className="text-xs text-muted">toque num número para ver ou agir</span>}>
        <Quadro itens={d.quadro.itens.filter((i) => i.na_lista || config.aparencia.mostrar_maquinas_no_quadro)} compacto aoTocar={setAtivo} />
        <div className="mt-3"><LegendaQuadro /></div>
      </Bloco>
    ),
    progresso: d.progresso && (
      <Bloco titulo="Progresso" key="progresso">
        <Progresso r={d.progresso} compacto />
        <dl className="grid grid-cols-2 tab:grid-cols-4 gap-2 mt-4">
          <Num rotulo="conferido" valor={formatPct(((d.progresso.abastecidos + d.progresso.nao_abastecidos) / (d.progresso.total || 1)) * 100, 0)} />
          <Num rotulo="pendentes" valor={String(d.progresso.pendentes)} />
          <Num rotulo="não abastecidos" valor={String(d.progresso.nao_abastecidos)} />
          <Num rotulo="lançamentos/hora" valor={String(d.progresso.ritmo_hora)} />
        </dl>
        {aberto && (
          <p className="text-sm text-muted mt-3">
            {d.progresso.pendentes === 0 && d.progresso.a_concluir ? (
              <span className="text-conc font-bold">Falta concluir {d.progresso.a_concluir} lançamento{d.progresso.a_concluir > 1 ? 's' : ''} (laranja no quadro)</span>
            ) : d.progresso.pendentes === 0 ? (
              <span className="text-ok font-bold inline-flex items-center gap-1"><IcCheck tamanho={18} /> Frota toda conferida</span>
            ) : d.progresso.previsao_termino ? (
              <>Previsão de término no ritmo atual: <b className="text-fg">{formatHoraBR(d.progresso.previsao_termino)}</b></>
            ) : (
              'Sem lançamentos na última hora para prever o término.'
            )}
          </p>
        )}
      </Bloco>
    ),
    indicadores: d.indicadores && (
      <Bloco titulo="Indicadores" key="indicadores" extra={d.comparacao ? <span className="text-xs text-muted">vs. média de {d.comparacao.movimentos} mov.</span> : null}>
        <dl className="grid grid-cols-2 tab:grid-cols-3 gap-x-4 gap-y-4">
          <Ind rotulo="Diesel total" v={`${formatLitros(d.indicadores.diesel_l)} L`} atual={d.indicadores.diesel_l} media={d.comparacao?.diesel_l} />
          <Ind rotulo="ARLA total" v={`${formatLitros(d.indicadores.arla_l)} L`} atual={d.indicadores.arla_l} media={d.comparacao?.arla_l} />
          <Ind rotulo="ARLA % do diesel" v={formatPct(d.indicadores.arla_pct)} atual={d.indicadores.arla_pct} media={d.comparacao?.arla_pct} />
          <Ind rotulo="Passageiros (Δ roleta)" v={formatInteiro(d.indicadores.passageiros)} atual={d.indicadores.passageiros} media={d.comparacao?.passageiros} />
          <Ind rotulo="Diesel médio / veículo" v={`${formatLitros(d.indicadores.diesel_medio)} L`} atual={d.indicadores.diesel_medio} media={d.comparacao?.diesel_medio} />
          <Ind rotulo="Passageiros / veículo" v={formatInteiro(d.indicadores.passageiros_por_veiculo)} atual={d.indicadores.passageiros_por_veiculo} media={d.comparacao?.passageiros_por_veiculo} />
        </dl>
      </Bloco>
    ),
    alertas: (
      <Bloco titulo={`Alertas${d.alertas.length ? ` (${d.alertas.length})` : ''}`} key="alertas">
        {!d.alertas.length ? (
          <p className="text-ok font-semibold flex items-center gap-2"><IcCheck /> Nenhum alerta.</p>
        ) : (
          <ul className="flex flex-col gap-2" data-testid="alertas">
            {d.alertas.map((a, i) => {
              const cls = `rounded-[var(--r-sm)] p-2.5 border-l-4 ${a.nivel === 'critico' ? 'border-bad bg-[color-mix(in_srgb,var(--bad)_10%,transparent)]' : 'border-warn bg-[color-mix(in_srgb,var(--warn)_10%,transparent)]'}`;
              const corpo = (
                <>
                  <p className="font-bold text-sm flex gap-1.5 items-start"><IcAlerta tamanho={18} className={`shrink-0 ${a.nivel === 'critico' ? 'text-bad' : 'text-warn'}`} /><span className="flex-1">{a.titulo}</span>{a.detalhamento && <IcSeta tamanho={18} className="shrink-0 text-muted" />}</p>
                  {a.detalhe && <p className="text-sm mt-0.5">{a.detalhe}</p>}
                  {a.veiculos && <p className="text-sm text-muted mt-0.5 num">{a.veiculos.slice(0, 30).join(' · ')}{a.veiculos.length > 30 ? ` … +${a.veiculos.length - 30}` : ''}</p>}
                </>
              );
              return (
                <li key={i}>
                  {a.detalhamento ? (
                    <button type="button" className={`${cls} w-full text-left hover:brightness-95 active:brightness-90 transition`} onClick={() => setAlertaAberto({ tipo: a.tipo, titulo: a.titulo })} data-testid={`alerta-${a.tipo}`}>
                      {corpo}
                      <span className="block text-xs font-semibold text-muted mt-1">Ver detalhes</span>
                    </button>
                  ) : (
                    <div className={cls}>{corpo}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Bloco>
    ),
    por_hora: d.por_hora.length > 0 && (
      <Bloco titulo="Lançamentos por hora" key="por_hora">
        <PorHora dados={d.por_hora} />
      </Bloco>
    ),
    por_abastecedor: (
      <Bloco titulo="Por abastecedor" key="por_abastecedor">
        {!d.por_abastecedor.length ? <p className="text-muted">Sem lançamentos.</p> : (
          <table className="tabela">
            <thead><tr><th>Abastecedor</th><th className="n">Lanç.</th><th className="n">Diesel (L)</th><th className="n">ARLA (L)</th></tr></thead>
            <tbody>
              {d.por_abastecedor.map((p) => (
                <tr key={p.nome}><td className="font-semibold">{p.nome}</td><td className="n num text-base">{p.lancamentos}</td><td className="n">{formatLitros(p.diesel_l)}</td><td className="n">{formatLitros(p.arla_l)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Bloco>
    ),
    ultimos: (
      <Bloco titulo="Últimos lançamentos" key="ultimos">
        {!d.ultimos.length ? <p className="text-muted">Nenhum ainda.</p> : (
          <ul className="grid tab:grid-cols-2 gap-x-6 [&>li]:border-b [&>li]:border-line">
            {d.ultimos.map((u) => (
              <li key={u.id}>
                <button className="w-full flex items-center gap-3 py-2 text-left hover:bg-surface-2 rounded-[var(--r-sm)] px-1" onClick={() => setDetalhe(u.id)}>
                  {u.tem_foto ? <img src={`/api/fotos/${u.id}?thumb=1`} alt="" loading="lazy" className="w-11 h-11 rounded-[var(--r-sm)] object-cover bg-surface-2" /> : <div className="w-11 h-11 rounded-[var(--r-sm)] bg-surface-2" />}
                  <span className="num text-xl w-16">{u.numero_ordem}</span>
                  <span className="flex-1 text-sm min-w-0 truncate">{u.abastecedor} · {formatLitros(u.diesel_l)} L{u.flags.length ? ` · ${u.flags.map((f) => FLAG_LABEL[f as Flag] ?? f).join(', ')}` : ''}</span>
                  <span className="text-sm text-muted">{formatHoraBR(u.registrado_em)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Bloco>
    ),
  };

  const ordem = config.aparencia.painel_admin_blocos;
  const zona = (z: string) => ordem.filter((b) => ZONA[b] === z).map((b) => blocos[b]).filter(Boolean);
  const topo = zona('topo');
  const principal = zona('principal');
  const lateral = zona('lateral');

  return (
    <div className="pagina">
      <CabecalhoPagina
        titulo={<>Painel{mov && <span className="num text-muted font-semibold">{formatDataBR(mov.data_referencia)}</span>}{mov?.atrasado ? <span className="pill pill-warn">Aberto há mais de 24 h</span> : null}</>}
        sub={
          mov ? (
            <>
              Aberto por {mov.aberto_por_nome} às {formatHoraBR(mov.aberto_em)}
              {mov.fechado_em ? `, fechado por ${mov.fechado_por_nome} às ${formatHoraBR(mov.fechado_em)}` : ', em andamento'}
            </>
          ) : undefined
        }
        acoes={
          <label className="filtro w-full tab:w-60">
            <span>Movimento exibido</span>
            <select className="input" value={movSel} onChange={(e) => setParams(e.target.value ? { movimento: e.target.value } : {})} aria-label="Movimento">
              <option value="">Mais recente</option>
              {movs.data?.map((m) => (
                <option key={m.id} value={m.id}>{formatDataBR(m.data_referencia, true)} · {m.status === 'ABERTO' ? 'aberto' : 'fechado'}</option>
              ))}
            </select>
          </label>
        }
      />
      {!mov && (
        <div className="card card-pad flex flex-wrap items-center gap-3">
          <p className="font-semibold flex-1">Nenhum movimento ainda. O abastecedor abre o movimento ao chegar.</p>
          <Link to="/movimento" className="btn btn-primary">Ver movimentos</Link>
        </div>
      )}
      {/* Layout em zonas: indicadores no topo; quadro, gráfico e últimos na coluna principal; alertas e equipe na lateral.
          A ordem dentro de cada zona segue Configurações > Aparência > Painel do administrador. */}
      {topo.length > 0 && <div className={`grid gap-4 items-stretch ${topo.length > 1 ? 'desk:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]' : ''}`}>{topo}</div>}
      {(principal.length > 0 || lateral.length > 0) && (
        <div className={`grid gap-4 items-start ${principal.length && lateral.length ? 'wide:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]' : ''}`}>
          {principal.length > 0 && <div className="flex flex-col gap-4 min-w-0">{principal}</div>}
          {lateral.length > 0 && <div className="flex flex-col gap-4 min-w-0 wide:sticky wide:top-[4.5rem]">{lateral}</div>}
        </div>
      )}
      {ativoAtual && mov && <AcoesVeiculo key={ativoAtual.veiculo_id + ativoAtual.situacao} item={ativoAtual} movimentoId={mov.id} movimentoAberto={aberto} origem="dashboard" aoFechar={() => setAtivo(null)} />}
      {detalhe && <DetalheAbastecimento id={detalhe} aoFechar={() => { setDetalhe(null); setNavIds(null); }} navegacao={{ ids: navIds ?? (q.data?.ultimos ?? []).map((u) => u.id), ir: setDetalhe }} />}
      {alertaAtual?.detalhamento && !detalhe && !ativo && (
        <DetalheAlerta
          alerta={alertaAtual}
          aoFechar={() => setAlertaAberto(null)}
          aoTocar={(l) => {
            if (l.abastecimento_id) {
              setNavIds(alertaAtual.detalhamento!.linhas.flatMap((x) => (x.abastecimento_id ? [x.abastecimento_id] : [])));
              setDetalhe(l.abastecimento_id);
              return;
            }
            const item = d.quadro?.itens.find((x) => x.veiculo_id === l.veiculo_id);
            if (item) setAtivo(item);
          }}
          podeTocar={(l) => !!l.abastecimento_id || !!d.quadro?.itens.some((x) => x.veiculo_id === l.veiculo_id)}
        />
      )}
    </div>
  );
}

function fmtCelula(v: string | number | null | undefined, tipo: TipoColuna): string {
  if (v === null || v === undefined || v === '') return '—';
  switch (tipo) {
    case 'inteiro': return formatInteiro(Number(v));
    case 'decimal': return formatLitros(Number(v));
    case 'data': return formatDataBR(String(v));
    case 'hora': return formatHoraBR(String(v));
    default: return String(v);
  }
}

type LinhaAlerta = NonNullable<Alerta['detalhamento']>['linhas'][number];

/** Detalhamento de um alerta: uma linha por veículo; tocar abre o lançamento (com setas) ou as ações do veículo. */
function DetalheAlerta({ alerta, aoFechar, aoTocar, podeTocar }: { alerta: Alerta; aoFechar: () => void; aoTocar: (l: LinhaAlerta) => void; podeTocar: (l: LinhaAlerta) => boolean }) {
  const det = alerta.detalhamento!;
  return (
    <Sheet aberto aoFechar={aoFechar} largo id="detalhe-alerta" titulo={<span className="flex gap-2 items-start"><IcAlerta tamanho={22} className={`shrink-0 mt-0.5 ${alerta.nivel === 'critico' ? 'text-bad' : 'text-warn'}`} />{alerta.titulo}</span>}>
      {alerta.detalhe && <p className="text-sm mb-3">{alerta.detalhe}</p>}
      <p className="text-sm text-muted mb-3">Toque num veículo para ver o lançamento ou agir.</p>
      <div className="tabela-wrap">
        <table className="tabela tabela-cards" data-testid="tabela-alerta">
          <thead><tr>{det.colunas.map((c) => <th key={c.campo} className={c.tipo === 'texto' || c.tipo === 'data' || c.tipo === 'hora' ? '' : 'n'}>{c.titulo}</th>)}</tr></thead>
          <tbody>
            {det.linhas.map((l) => {
              const toca = podeTocar(l);
              return (
                <tr key={l.veiculo_id} className={toca ? 'clicavel' : ''} onClick={toca ? () => aoTocar(l) : undefined} data-testid={`linha-alerta-${l.numero_ordem}`}>
                  {det.colunas.map((c, j) => (
                    <td key={c.campo} className={`${j === 0 ? 'num cel-titulo' : ''} ${c.tipo === 'texto' || c.tipo === 'data' || c.tipo === 'hora' ? '' : 'n'}`} data-rotulo={c.titulo}>{fmtCelula(l[c.campo], c.tipo)}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Sheet>
  );
}

function Bloco({ titulo, children, classe = '', extra }: { titulo: string; children: ReactNode; classe?: string; extra?: ReactNode }) {
  return (
    <section className={`card card-pad h-full ${classe}`}>
      <TituloSecao titulo={titulo} aside={extra} />
      {children}
    </section>
  );
}

function Num({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex flex-col-reverse bg-surface-2 rounded-[var(--r-sm)] px-3 py-2.5">
      <dt className="kpi-k first-letter:uppercase">{rotulo}</dt>
      <dd className="kpi-v">{valor}</dd>
    </div>
  );
}

function Ind({ rotulo, v, atual, media }: { rotulo: string; v: string; atual: number | null; media?: number | null }) {
  const dif = atual !== null && media ? ((atual - media) / media) * 100 : null;
  return (
    <div>
      <dt className="text-[0.8rem] text-muted font-semibold">{rotulo}</dt>
      <dd className="num text-2xl leading-tight">{v}</dd>
      {dif !== null && Number.isFinite(dif) && (
        <dd className="text-xs text-muted">
          {dif >= 0 ? '▲' : '▼'} {formatPct(Math.abs(dif), 0)} vs. média
        </dd>
      )}
    </div>
  );
}

function PorHora({ dados }: { dados: { rotulo: string; quantidade: number }[] }) {
  const max = Math.max(1, ...dados.map((d) => d.quantidade));
  return (
    <div className="flex items-end gap-1 h-40" role="img" aria-label="Lançamentos por hora">
      {dados.map((d) => (
        <div key={d.rotulo} className="flex-1 flex flex-col items-center justify-end h-full min-w-0" title={`${d.rotulo}: ${d.quantidade}`}>
          <span className="text-[0.7rem] font-semibold num mb-0.5">{d.quantidade || ''}</span>
          <div className="w-full rounded-t-[3px] bg-accent" style={{ height: `${(d.quantidade / max) * 100}%`, minHeight: d.quantidade ? 3 : 0 }} />
          <span className="text-[0.65rem] text-muted mt-1">{d.rotulo.replace('h', '')}</span>
        </div>
      ))}
    </div>
  );
}
