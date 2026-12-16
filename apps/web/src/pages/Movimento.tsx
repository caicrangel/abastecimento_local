import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dataLocalISO, FLAG_LABEL, TIPO_LABEL, TIPOS_VEICULO, type Flag, formatDataBR, formatDataHoraBR, formatHoraBR, formatInteiro, formatLitros, somarDias } from '@cbh/shared';
import { api, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import { useEstado } from '../lib/dados';
import type { EstadoAtual, ItemQuadro, ResumoMovimento, ResumoQuadro } from '../lib/tipos';
import { AcoesVeiculo } from '../components/AcoesVeiculo';
import { DetalheAbastecimento } from '../components/DetalheAbastecimento';
import { IcBomba, IcCheck, IcDesfazer, IcDownload, IcLixo, IcSeta, IcX } from '../components/Icones';
import { CabecalhoPagina } from '../components/Pagina';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { FecharMovimento } from './PainelAbastecedor';

type Aba = 'PENDENTE' | 'ABASTECIDO' | 'NAO_ABASTECIDO';

/** Movimento (admin e conferente): lista com filtros; com ?id= mostra o detalhe. */
export function Movimento() {
  const [params] = useSearchParams();
  const id = params.get('id');
  return id ? <DetalheMovimento selId={id} /> : <ListaMovimentos />;
}

type LinhaMov = ResumoMovimento & { diesel_l: number; arla_l: number };
const hojeISO = () => dataLocalISO(new Date());

function ListaMovimentos() {
  const { admin } = useApp();
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const estado = useEstado();
  // data e hora: com hora, pega os movimentos iniciados dentro da janela (ex.: 07/12 17:00 a 08/12 05:00)
  const [f, setF] = useState({ de: `${somarDias(hojeISO(), -30)}T00:00`, ate: `${hojeISO()}T23:59`, status: '', usuario: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const movs = useQuery({ queryKey: ['movimentos', qs], queryFn: () => api<LinhaMov[]>(`/api/movimentos?${qs}`) });
  const usuarios = useQuery({ queryKey: ['usuarios-nomes'], queryFn: () => api<{ id: string; nome: string; perfil: string }[]>('/api/usuarios/nomes') });
  const abrir = useMutation({
    mutationFn: () => api<ResumoMovimento>('/api/movimentos/abrir', { method: 'POST' }),
    onSuccess: (m) => { toast('Movimento aberto', 'sucesso'); qc.invalidateQueries(); nav(`/movimento?id=${m.id}`); },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });
  const lista = movs.data ?? [];
  const tot = lista.reduce((t, m) => ({ ab: t.ab + m.abastecidos, nao: t.nao + m.nao_abastecidos, diesel: t.diesel + m.diesel_l, arla: t.arla + m.arla_l }), { ab: 0, nao: 0, diesel: 0, arla: 0 });
  const periodo = (dias: number) => setF({ ...f, de: `${somarDias(hojeISO(), -dias)}T00:00`, ate: `${hojeISO()}T23:59` });

  return (
    <div className="pagina">
      <CabecalhoPagina
        titulo="Movimentos"
        sub="Cada movimento é uma noite de abastecimento. Toque numa linha para ver o quadro, os lançamentos e os não abastecidos."
        acoes={<a className="btn btn-ghost" href={`/api/relatorios/R1?de=${f.de}&ate=${f.ate}&formato=xlsx`} download data-testid="exportar-movimentos"><IcDownload /> Exportar XLSX</a>}
      />

      {admin && estado.data?.pode_abrir && (
        <div className="card card-pad flex flex-wrap items-center gap-3 border-2 !border-accent">
          <p className="flex-1 min-w-60 font-semibold">Nenhum movimento aberto. O de hoje ({formatDataBR(estado.data.data_referencia_atual)}) ainda não foi aberto.</p>
          <button className="btn btn-primary" disabled={abrir.isPending} onClick={() => abrir.mutate()} data-testid="admin-abrir">Abrir movimento de {formatDataBR(estado.data.data_referencia_atual)}</button>
        </div>
      )}

      <section className="card card-pad flex flex-col gap-3" aria-label="Filtros" data-testid="filtros-movimentos">
        <div className="grid gap-3 grid-cols-1 tab:grid-cols-2 wide:grid-cols-4">
          <label className="filtro">
            <span>De (data e hora)</span>
            <input type="datetime-local" className="input" value={f.de} max={f.ate} onChange={(e) => setF({ ...f, de: e.target.value })} data-testid="filtro-de" />
          </label>
          <label className="filtro">
            <span>Até (data e hora)</span>
            <input type="datetime-local" className="input" value={f.ate} min={f.de} onChange={(e) => setF({ ...f, ate: e.target.value })} data-testid="filtro-ate" />
          </label>
          <label className="filtro">
            <span>Situação</span>
            <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} data-testid="filtro-status">
              <option value="">Todas</option>
              <option value="ABERTO">Aberto</option>
              <option value="FECHADO">Fechado</option>
            </select>
          </label>
          <label className="filtro">
            <span>Operador (iniciou ou fechou)</span>
            <select className="input" value={f.usuario} onChange={(e) => setF({ ...f, usuario: e.target.value })} data-testid="filtro-operador">
              <option value="">Todos</option>
              {usuarios.data?.filter((u) => u.perfil !== 'CONFERENTE').map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="segmentado" aria-label="Período rápido">
            {[7, 30, 90].map((d) => <button key={d} type="button" onClick={() => periodo(d)}>{d} dias</button>)}
          </div>
          <p className="text-xs text-muted flex-1 min-w-60">Com hora, entram os movimentos <b>iniciados</b> no intervalo. Ex.: de 07/12 17:00 até 08/12 05:00 traz o movimento da noite de 07/12.</p>
        </div>
      </section>

      {lista.length > 0 && (
        <dl className="kpis" data-testid="totais-movimentos">
          <div className="kpi"><dd className="kpi-v">{formatInteiro(lista.length)}</dd><dt className="kpi-k">movimento(s)</dt></div>
          <div className="kpi"><dd className="kpi-v">{formatInteiro(tot.ab)}</dd><dt className="kpi-k">abastecidos</dt></div>
          <div className="kpi"><dd className={`kpi-v ${tot.nao ? 'text-bad' : ''}`}>{formatInteiro(tot.nao)}</dd><dt className="kpi-k">não abastecidos</dt></div>
          <div className="kpi"><dd className="kpi-v">{formatLitros(tot.diesel)}<small className="text-base text-muted"> L</small></dd><dt className="kpi-k">diesel</dt></div>
          <div className="kpi"><dd className="kpi-v">{formatLitros(tot.arla)}<small className="text-base text-muted"> L</small></dd><dt className="kpi-k">ARLA</dt></div>
        </dl>
      )}

      <section className="card overflow-hidden">
        {movs.isLoading ? (
          <div className="skeleton h-40 m-4" />
        ) : !lista.length ? (
          <p className="vazio" data-testid="lista-vazia"><b>Nenhum movimento com esses filtros.</b>Amplie o período ou limpe a situação e o operador.</p>
        ) : (
          <>
          {/* celular: cartões */}
          <ul className="tab:hidden divide-y divide-[var(--border)]" data-testid="cartoes-movimentos">
            {lista.map((m) => (
              <li key={m.id}>
                <button className="w-full text-left px-[var(--pad)] py-3 flex items-center gap-3 active:bg-surface-2" onClick={() => nav(`/movimento?id=${m.id}`)} data-testid="cartao-movimento">
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-2 flex-wrap">
                      <b className="num text-xl">{formatDataBR(m.data_referencia, true)}</b>
                      <span className={`pill ${m.status === 'ABERTO' ? 'pill-ok' : 'pill-muted'}`}>{m.status === 'ABERTO' ? 'Aberto' : 'Fechado'}</span>
                    </span>
                    <span className="block text-sm">
                      <b>{m.abastecidos}</b> abastecidos · <b className={m.nao_abastecidos ? 'text-bad' : ''}>{m.nao_abastecidos}</b> não abast.{m.pendentes ? <> · {m.pendentes} pendentes</> : null} · <b>{formatLitros(m.diesel_l)}</b> L
                    </span>
                    <span className="block text-xs text-muted truncate">Iniciou {m.aberto_por_nome}{m.fechado_por_nome ? ` · fechou ${m.fechado_por_nome}` : ''}</span>
                  </span>
                  <IcSeta tamanho={18} />
                </button>
              </li>
            ))}
          </ul>
          <div className="tabela-wrap hidden tab:block">
          <table className="tabela" data-testid="tabela-movimentos">
            <thead>
              <tr><th>Data</th><th>Situação</th><th>Iniciou</th><th>Fechou</th><th className="n">Abastecidos</th><th className="n">Não abast.</th><th className="n hidden desk:table-cell">Pendentes</th><th className="n">Diesel (L)</th><th className="n hidden desk:table-cell">ARLA (L)</th><th></th></tr>
            </thead>
            <tbody>
              {lista.map((m) => (
                <tr key={m.id} className="clicavel" onClick={() => nav(`/movimento?id=${m.id}`)} data-testid="linha-movimento">
                  <td className="num">{formatDataBR(m.data_referencia, true)}</td>
                  <td>
                    <span className={`pill ${m.status === 'ABERTO' ? 'pill-ok' : 'pill-muted'}`}>{m.status === 'ABERTO' ? 'Aberto' : 'Fechado'}</span>
                    {m.atrasado && <span className="pill pill-bad ml-1.5">+24 h</span>}
                  </td>
                  <td className="whitespace-nowrap">{m.aberto_por_nome}<span className="sub">{formatHoraBR(m.aberto_em)}</span></td>
                  <td className="whitespace-nowrap">{m.fechado_em ? <>{m.fechado_por_nome ?? '—'}<span className="sub">{formatDataHoraCurta(m.fechado_em, m.data_referencia)}</span></> : <span className="text-muted">—</span>}</td>
                  <td className="n">{formatInteiro(m.abastecidos)}</td>
                  <td className={`n ${m.nao_abastecidos ? 'text-bad font-semibold' : ''}`}>{formatInteiro(m.nao_abastecidos)}</td>
                  <td className="n hidden desk:table-cell">{m.pendentes ? formatInteiro(m.pendentes) : '—'}</td>
                  <td className="n">{formatLitros(m.diesel_l)}</td>
                  <td className="n hidden desk:table-cell">{formatLitros(m.arla_l)}</td>
                  <td className="text-right text-muted w-8"><IcSeta tamanho={18} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4}>Total · {lista.length} movimento(s)</td>
                <td className="n">{formatInteiro(tot.ab)}</td>
                <td className="n">{formatInteiro(tot.nao)}</td>
                <td className="hidden desk:table-cell"></td>
                <td className="n">{formatLitros(tot.diesel)}</td>
                <td className="n hidden desk:table-cell">{formatLitros(tot.arla)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
          </div>
          </>
        )}
      </section>
    </div>
  );
}

/** "08/12 07:39" quando fechou em outro dia; só a hora quando foi no mesmo dia do movimento. */
function formatDataHoraCurta(quando: string, dataRef: string) {
  const d = dataLocalISO(new Date(quando));
  return d === dataRef ? formatHoraBR(quando) : `${formatDataBR(d)} ${formatHoraBR(quando)}`;
}

function DetalheMovimento({ selId }: { selId: string }) {
  const { config, admin } = useApp();
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const det = useQuery({
    queryKey: ['movimento', selId],
    queryFn: () => api<{ movimento: ResumoMovimento; quadro: { itens: ItemQuadro[]; resumo: ResumoQuadro } }>(`/api/movimentos/${selId}`),
    enabled: !!selId,
    refetchInterval: config.intervalo_atualizacao_s * 1000,
  });
  const [aba, setAba] = useState<Aba | null>(null);
  const [ativo, setAtivo] = useState<{ item: ItemQuadro; nao: boolean } | null>(null);
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [fechar, setFechar] = useState(false);
  const [reabrir, setReabrir] = useState(false);
  const [just, setJust] = useState('');
  const [excluir, setExcluir] = useState(false);
  const [justExc, setJustExc] = useState('');
  const [confDataExc, setConfDataExc] = useState('');

  const reabrirM = useMutation({
    mutationFn: () => api(`/api/movimentos/${selId}/reabrir`, { method: 'POST', json: { justificativa: just } }),
    onSuccess: () => { toast('Movimento reaberto', 'sucesso'); setReabrir(false); setJust(''); qc.invalidateQueries(); },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });
  const excluirM = useMutation({
    mutationFn: () => api<{ data_referencia: string; abastecimentos: number }>(`/api/movimentos/${selId}`, { method: 'DELETE', json: { justificativa: justExc } }),
    onSuccess: (r) => {
      toast(`Movimento de ${formatDataBR(r.data_referencia)} excluído`, 'sucesso');
      setExcluir(false); setJustExc(''); setConfDataExc('');
      nav('/movimento');
      qc.invalidateQueries();
    },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });
  const desfazer = useMutation({
    mutationFn: (v: string) => api(`/api/movimentos/${selId}/veiculos/${v}`, { method: 'PATCH', json: { situacao: 'PENDENTE' } }),
    onSuccess: () => { toast('Voltou para pendente', 'info'); qc.invalidateQueries(); },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });

  const m = det.data?.movimento;
  const abaAtual: Aba = aba ?? (m?.status === 'FECHADO' ? 'ABASTECIDO' : 'PENDENTE');
  const itens = useMemo(() => det.data?.quadro.itens ?? [], [det.data]);
  const porAba = (s: Aba) => itens.filter((i) => i.situacao === s && (i.na_lista || s === 'ABASTECIDO'));
  // ---- filtros da tabela (valem para a aba aberta; as setas do detalhe seguem a lista filtrada)
  const [fNum, setFNum] = useState('');
  const [fTipo, setFTipo] = useState('');
  const [fPessoa, setFPessoa] = useState('');
  const [fAlerta, setFAlerta] = useState('');
  const [fMotivo, setFMotivo] = useState('');
  const [ordem, setOrdem] = useState<'numero' | 'hora' | 'diesel'>('numero');
  const pessoaDe = (i: ItemQuadro) => (i.situacao === 'NAO_ABASTECIDO' ? i.ciencia_por_nome : i.abastecedor) ?? '';
  const filtrosAtivos = [fNum, fTipo, fPessoa, fAlerta, fMotivo].filter(Boolean).length;
  const limparFiltros = () => { setFNum(''); setFTipo(''); setFPessoa(''); setFAlerta(''); setFMotivo(''); };
  const lista = (s: Aba) => {
    const busca = fNum.trim();
    const out = porAba(s).filter(
      (i) =>
        (!busca || i.numero_ordem.includes(busca)) &&
        (!fTipo || i.tipo === fTipo) &&
        (!fPessoa || s === 'PENDENTE' || pessoaDe(i) === fPessoa) &&
        (!fAlerta || s !== 'ABASTECIDO' || (fAlerta === 'com' ? !!i.flags?.length : fAlerta === 'sem' ? !i.flags?.length : !!i.flags?.includes(fAlerta))) &&
        (!fMotivo || s !== 'NAO_ABASTECIDO' || i.motivo === fMotivo),
    );
    if (ordem === 'hora') {
      const h = (i: ItemQuadro) => (s === 'NAO_ABASTECIDO' ? i.ciencia_em : i.hora) ?? '';
      return [...out].sort((a, b) => h(a).localeCompare(h(b)));
    }
    if (ordem === 'diesel' && s === 'ABASTECIDO') return [...out].sort((a, b) => (b.diesel_l ?? -1) - (a.diesel_l ?? -1));
    return out;
  };
  const aberto = m?.status === 'ABERTO';
  const r = det.data?.quadro.resumo;
  const estadoParaFechar: EstadoAtual | null = det.data && m ? { agora: '', data_referencia_atual: m.data_referencia, movimento: m, pode_abrir: false, ultimo: null, quadro: det.data.quadro } : null;
  const ativoAtual = ativo ? { ...ativo, item: itens.find((i) => i.veiculo_id === ativo.item.veiculo_id) ?? ativo.item } : null;

  return (
    <div className="pagina">
      <CabecalhoPagina
        voltar={{ onClick: () => nav('/movimento'), rotulo: 'Movimentos', testid: 'voltar-movimentos' }}
        titulo={
          m ? (
            <>
              <span className="num">{formatDataBR(m.data_referencia, true)}</span>
              <span className={`pill ${aberto ? 'pill-ok' : 'pill-muted'}`}>{aberto ? 'Aberto' : 'Fechado'}</span>
              {m.atrasado && <span className="pill pill-bad" title="Aberto há mais de 24 h">aberto há mais de 24 h</span>}
            </>
          ) : (
            'Movimento'
          )
        }
        sub={
          m && (
            <>
              Aberto por <b className="text-fg">{m.aberto_por_nome}</b> em {formatDataHoraBR(m.aberto_em)}
              {m.fechado_em && <>. Fechado por <b className="text-fg">{m.fechado_por_nome ?? 'sistema'}</b> em {formatDataHoraBR(m.fechado_em)}</>}
            </>
          )
        }
        acoes={
          m && admin ? (
            aberto ? (
              <>
                <button className="btn btn-ghost text-bad" onClick={() => setExcluir(true)} data-testid="admin-excluir"><IcLixo /> Excluir</button>
                <button className="btn btn-primary" onClick={() => setFechar(true)} data-testid="admin-fechar">Fechar movimento</button>
              </>
            ) : (
              <>
                <button className="btn btn-ghost text-bad" onClick={() => setExcluir(true)} data-testid="admin-excluir"><IcLixo /> Excluir</button>
                <button className="btn btn-ghost" onClick={() => setReabrir(true)} data-testid="admin-reabrir"><IcDesfazer /> Reabrir</button>
              </>
            )
          ) : undefined
        }
      />

      {!m ? (
        det.isError ? <p className="card card-pad">Movimento não encontrado.</p> : <div className="skeleton h-40" />
      ) : (
        <>
          <dl className="kpis">
            <div className="kpi"><dd className="kpi-v">{formatInteiro(r?.total ?? 0)}</dd><dt className="kpi-k">na lista do dia</dt></div>
            <div className="kpi"><dd className="kpi-v text-ok">{formatInteiro(m.abastecidos)}</dd><dt className="kpi-k">abastecidos</dt></div>
            <div className="kpi"><dd className={`kpi-v ${m.nao_abastecidos ? 'text-bad' : ''}`}>{formatInteiro(m.nao_abastecidos)}</dd><dt className="kpi-k">não abastecidos</dt></div>
            <div className="kpi"><dd className="kpi-v">{formatInteiro(r?.pendentes ?? 0)}</dd><dt className="kpi-k">{aberto ? 'faltam conferir' : 'pendentes'}</dt></div>
          </dl>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-[var(--pad)] py-3 border-b border-line">
              <div className="segmentado" role="tablist">
                {(
                  [
                    ['PENDENTE', 'Pendentes'],
                    ['ABASTECIDO', 'Abastecidos'],
                    ['NAO_ABASTECIDO', 'Não abastecidos'],
                  ] as [Aba, string][]
                ).map(([k, rot]) => (
                  <button key={k} role="tab" aria-selected={abaAtual === k} aria-pressed={abaAtual === k} onClick={() => setAba(k)} data-testid={`aba-${k}`}>
                    {rot} <span className="num text-base">{porAba(k).length}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <a className="btn btn-ghost btn-sm" href={`/api/relatorios/R2?de=${m.data_referencia}&ate=${m.data_referencia}&formato=xlsx`} download data-testid="exportar-movimento"><IcDownload tamanho={18} /> Lançamentos</a>
                <a className="btn btn-ghost btn-sm" href={`/api/relatorios/R3?de=${m.data_referencia}&ate=${m.data_referencia}&formato=xlsx`} download><IcDownload tamanho={18} /> Não abastecidos</a>
              </div>
            </div>
            <BarraFiltros
              aba={abaAtual}
              itens={porAba(abaAtual)}
              pessoaDe={pessoaDe}
              mostrando={lista(abaAtual).length}
              fNum={fNum} setFNum={setFNum}
              fTipo={fTipo} setFTipo={setFTipo}
              fPessoa={fPessoa} setFPessoa={setFPessoa}
              fAlerta={fAlerta} setFAlerta={setFAlerta}
              fMotivo={fMotivo} setFMotivo={setFMotivo}
              ordem={ordem} setOrdem={setOrdem}
              ativos={filtrosAtivos}
              limpar={limparFiltros}
            />
            <div className="tabela-wrap">
            {abaAtual === 'PENDENTE' && (
              <table className="tabela tabela-cards">
                <thead><tr><th>Nº</th><th>Modelo</th><th className="n">Tanque</th><th className="n">Última roleta</th><th></th></tr></thead>
                <tbody>
                  {lista('PENDENTE').map((i) => (
                    <tr key={i.veiculo_id}>
                      <td className="num cel-titulo">{i.numero_ordem}{i.diario_obrigatorio && <span className="pill pill-bad" title="Abastecimento diário obrigatório">diário</span>}</td>
                      <td data-rotulo="Modelo">{i.modelo}</td>
                      <td className="n" data-rotulo="Tanque">{formatLitros(i.tanque_diesel_l)} L</td>
                      <td className="n" data-rotulo="Última roleta">{i.ultima_roleta !== null && i.ultima_roleta !== undefined ? formatInteiro(i.ultima_roleta) : '—'}</td>
                      <td className={`text-right whitespace-nowrap cel-acoes ${admin && aberto ? '' : 'cel-vazia'}`}>
                        {admin && aberto && (
                          <>
                            <button className="btn btn-ghost btn-sm mr-1" onClick={() => nav(`/lancar?veiculo=${i.veiculo_id}`)}><IcBomba tamanho={18} /> Lançar</button>
                            <button className="btn btn-soft btn-sm" onClick={() => setAtivo({ item: i, nao: true })}>Não abasteceu</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!porAba('PENDENTE').length && <tr><td colSpan={5} className="cel-largo text-ok font-semibold"><span className="inline-flex items-center gap-1.5"><IcCheck tamanho={18} /> Nenhum pendente.</span></td></tr>}
                  {!!porAba('PENDENTE').length && !lista('PENDENTE').length && <SemResultado colSpan={5} limpar={limparFiltros} />}
                </tbody>
              </table>
            )}
            {abaAtual === 'ABASTECIDO' && (
              <table className="tabela tabela-cards">
                <thead><tr><th>Nº</th><th>Hora</th><th className="n">Diesel</th><th className="n">ARLA</th><th className="n">Roleta</th><th className="n">Pass.</th><th>Abastecedor</th><th>Alertas</th></tr></thead>
                <tbody>
                  {lista('ABASTECIDO').map((i) => (
                    <tr key={i.veiculo_id} className="clicavel" onClick={() => i.abastecimento_id && setDetalhe(i.abastecimento_id)}>
                      <td className="num cel-titulo">{i.numero_ordem}{!i.na_lista && <span className="pill pill-muted">fora da lista</span>}{i.flags?.length ? <span className="pill pill-warn tab:hidden">{i.flags.length} alerta(s)</span> : null}</td>
                      <td data-rotulo="Hora">{formatHoraBR(i.hora)}</td>
                      <td className="n" data-rotulo="Diesel (L)">{formatLitros(i.diesel_l)}</td>
                      <td className="n" data-rotulo="ARLA (L)">{i.usa_arla ? formatLitros(i.arla_l) : '—'}</td>
                      <td className="n" data-rotulo="Roleta">{i.roleta !== null && i.roleta !== undefined ? formatInteiro(i.roleta) : i.roleta_nao_lida_motivo ? 'não lida' : '—'}</td>
                      <td className="n" data-rotulo="Passageiros">{i.passageiros !== null && i.passageiros !== undefined ? formatInteiro(i.passageiros) : '—'}</td>
                      <td data-rotulo="Abastecedor">{i.abastecedor}</td>
                      <td className="cel-vazia">{i.flags?.length ? <span className="pill pill-warn" title={i.flags.map((f) => FLAG_LABEL[f as Flag] ?? f).join(', ')}>{i.flags.length}</span> : ''}</td>
                    </tr>
                  ))}
                  {!lista('ABASTECIDO').length && <SemResultado colSpan={8} limpar={filtrosAtivos ? limparFiltros : undefined} />}
                </tbody>
              </table>
            )}
            {abaAtual === 'NAO_ABASTECIDO' && (
              <table className="tabela tabela-cards">
                <thead><tr><th>Nº</th><th>Motivo</th><th>Ciência</th><th>Hora</th><th className="n">Roleta</th><th></th></tr></thead>
                <tbody>
                  {lista('NAO_ABASTECIDO').map((i) => (
                    <tr key={i.veiculo_id}>
                      <td className="num cel-titulo">{i.numero_ordem}<span className="pill pill-bad">não abastecido</span></td>
                      <td className="cel-largo" data-rotulo="Motivo"><span>{i.motivo}{i.observacao ? <span className="sub">{i.observacao}</span> : null}</span></td>
                      <td data-rotulo="Ciência">{i.ciencia_por_nome}</td>
                      <td data-rotulo="Hora">{formatHoraBR(i.ciencia_em)}</td>
                      <td className="n" data-rotulo="Roleta">{i.roleta !== null && i.roleta !== undefined ? formatInteiro(i.roleta) : 'não lida'}</td>
                      <td className={`text-right whitespace-nowrap cel-acoes ${admin && aberto ? '' : 'cel-vazia'}`}>
                        {admin && aberto && (
                          <>
                            <button className="btn btn-ghost btn-sm mr-1" onClick={() => nav(`/lancar?veiculo=${i.veiculo_id}`)}>Chegou</button>
                            <button className="btn btn-soft btn-sm" disabled={desfazer.isPending} onClick={() => desfazer.mutate(i.veiculo_id)}><IcDesfazer tamanho={18} /> Desfazer</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!lista('NAO_ABASTECIDO').length && <SemResultado colSpan={6} limpar={filtrosAtivos ? limparFiltros : undefined} />}
                </tbody>
              </table>
            )}
            </div>
          </section>
        </>
      )}

      {ativoAtual && m && <AcoesVeiculo key={ativoAtual.item.veiculo_id + ativoAtual.item.situacao} item={ativoAtual.item} movimentoId={m.id} movimentoAberto={admin && aberto} iniciarEmNao={ativoAtual.nao} origem="movimento" aoFechar={() => setAtivo(null)} />}
      {detalhe && (
        <DetalheAbastecimento
          id={detalhe}
          aoFechar={() => setDetalhe(null)}
          // setas: passa pelos abastecidos na ordem da tabela (com os filtros aplicados)
          navegacao={{ ids: lista('ABASTECIDO').flatMap((i) => (i.abastecimento_id ? [i.abastecimento_id] : [])), ir: setDetalhe }}
        />
      )}
      {fechar && estadoParaFechar && (
        <FecharMovimento e={estadoParaFechar} aoFechar={() => setFechar(false)} aoAbrirVeiculo={(i) => { setFechar(false); setAtivo({ item: i, nao: false }); }} aoConcluir={() => setFechar(false)} />
      )}
      {m && (
        <Sheet aberto={excluir} aoFechar={() => setExcluir(false)} titulo={`Excluir movimento de ${formatDataBR(m.data_referencia)}`} id="excluir-movimento">
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); excluirM.mutate(); }}>
            <p className="rounded-xl bg-bad/10 p-3 text-sm">
              <b>Não tem volta.</b> Apaga o movimento inteiro: <b>{m.abastecidos}</b> abastecimento(s) com as fotos, <b>{m.nao_abastecidos}</b> marcação(ões) de não abastecido e as leituras de roleta dele.
              A próxima leitura de cada veículo passa a contar a partir da anterior a este dia. Fica registrado na auditoria (quem, quando, justificativa e os totais).
            </p>
            {aberto && <p className="text-sm text-muted">Ele está aberto: depois de excluir, dá para iniciar o movimento do dia de novo.</p>}
            <label className="campo-label" htmlFor="just-excluir">Justificativa</label>
            <input id="just-excluir" className="input" value={justExc} onChange={(e) => setJustExc(e.target.value)} minLength={3} required placeholder="Ex.: aberto por engano" data-testid="just-excluir" />
            <label className="campo-label" htmlFor="conf-excluir">Para confirmar, digite a data <b>{formatDataBR(m.data_referencia)}</b></label>
            <input id="conf-excluir" className="input num" inputMode="numeric" value={confDataExc} onChange={(e) => setConfDataExc(e.target.value)} placeholder={formatDataBR(m.data_referencia)} data-testid="conf-excluir" />
            <button className="btn btn-bad" disabled={justExc.trim().length < 3 || confDataExc.trim() !== formatDataBR(m.data_referencia) || excluirM.isPending} data-testid="confirmar-excluir">
              <IcLixo /> Excluir movimento
            </button>
          </form>
        </Sheet>
      )}
      <Sheet aberto={reabrir} aoFechar={() => setReabrir(false)} titulo="Reabrir movimento" id="reabrir">
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); reabrirM.mutate(); }}>
          <p>Reabrir permite lançar ou marcar veículos depois do fechamento. A justificativa fica na auditoria.</p>
          <label className="campo-label" htmlFor="just-reabrir">Justificativa</label>
          <input id="just-reabrir" className="input" value={just} onChange={(e) => setJust(e.target.value)} minLength={3} required />
          <button className="btn btn-primary" disabled={just.trim().length < 3 || reabrirM.isPending}>Reabrir</button>
        </form>
      </Sheet>
    </div>
  );
}

/** Filtros da tabela do movimento: nº, tipo, abastecedor (ou quem marcou), alerta, motivo e ordem. */
function BarraFiltros(p: {
  aba: Aba;
  itens: ItemQuadro[];
  pessoaDe: (i: ItemQuadro) => string;
  mostrando: number;
  fNum: string; setFNum: (v: string) => void;
  fTipo: string; setFTipo: (v: string) => void;
  fPessoa: string; setFPessoa: (v: string) => void;
  fAlerta: string; setFAlerta: (v: string) => void;
  fMotivo: string; setFMotivo: (v: string) => void;
  ordem: 'numero' | 'hora' | 'diesel'; setOrdem: (v: 'numero' | 'hora' | 'diesel') => void;
  ativos: number;
  limpar: () => void;
}) {
  const unicos = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const tipos = TIPOS_VEICULO.filter((t) => p.itens.some((i) => i.tipo === t));
  const pessoas = unicos(p.itens.map(p.pessoaDe));
  const flags = unicos(p.itens.flatMap((i) => i.flags ?? []));
  const motivos = unicos(p.itens.map((i) => i.motivo));
  return (
    <div className="filtros-movimento" data-testid="filtros-movimento">
      <label className="filtro">
        <span>Nº de ordem</span>
        <input className="input" inputMode="numeric" placeholder="Buscar" value={p.fNum} onChange={(e) => p.setFNum(e.target.value.replace(/\D/g, ''))} data-testid="filtro-numero" />
      </label>
      {tipos.length > 1 && (
        <label className="filtro">
          <span>Tipo</span>
          <select className="input" value={p.fTipo} onChange={(e) => p.setFTipo(e.target.value)} data-testid="filtro-tipo">
            <option value="">Todos</option>
            {tipos.map((t) => <option key={t} value={t}>{TIPO_LABEL[t]}</option>)}
          </select>
        </label>
      )}
      {p.aba !== 'PENDENTE' && pessoas.length > 0 && (
        <label className="filtro">
          <span>{p.aba === 'ABASTECIDO' ? 'Abastecedor' : 'Marcado por'}</span>
          <select className="input" value={p.fPessoa} onChange={(e) => p.setFPessoa(e.target.value)} data-testid="filtro-pessoa">
            <option value="">Todos</option>
            {pessoas.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
      )}
      {p.aba === 'ABASTECIDO' && (
        <label className="filtro">
          <span>Alertas</span>
          <select className="input" value={p.fAlerta} onChange={(e) => p.setFAlerta(e.target.value)} data-testid="filtro-alerta">
            <option value="">Todos</option>
            <option value="com">Com alerta</option>
            <option value="sem">Sem alerta</option>
            {flags.map((f) => <option key={f} value={f}>{FLAG_LABEL[f as Flag] ?? f}</option>)}
          </select>
        </label>
      )}
      {p.aba === 'NAO_ABASTECIDO' && motivos.length > 0 && (
        <label className="filtro">
          <span>Motivo</span>
          <select className="input" value={p.fMotivo} onChange={(e) => p.setFMotivo(e.target.value)} data-testid="filtro-motivo">
            <option value="">Todos</option>
            {motivos.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
      )}
      {p.aba !== 'PENDENTE' && (
        <label className="filtro">
          <span>Ordem</span>
          <select className="input" value={p.ordem} onChange={(e) => p.setOrdem(e.target.value as 'numero' | 'hora' | 'diesel')} data-testid="filtro-ordem">
            <option value="numero">Nº de ordem</option>
            <option value="hora">Hora</option>
            {p.aba === 'ABASTECIDO' && <option value="diesel">Maior diesel</option>}
          </select>
        </label>
      )}
      <div className="filtros-movimento-fim">
        {p.ativos > 0 && (
          <>
            <span className="text-sm text-muted" data-testid="filtro-contagem"><b className="text-fg">{p.mostrando}</b> de {p.itens.length}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={p.limpar} data-testid="limpar-filtros"><IcX tamanho={16} /> Limpar</button>
          </>
        )}
      </div>
    </div>
  );
}

function SemResultado({ colSpan, limpar }: { colSpan: number; limpar?: () => void }) {
  return (
    <tr>
      <td colSpan={colSpan} className="cel-largo text-muted">
        {limpar ? (
          <span className="inline-flex flex-wrap items-center gap-2">Nenhum veículo com esses filtros. <button type="button" className="btn btn-ghost btn-sm" onClick={limpar}>Limpar filtros</button></span>
        ) : (
          'Nenhum veículo.'
        )}
      </td>
    </tr>
  );
}
