import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dataLocalISO, formatDataBR, formatDataHoraBR, formatHoraBR, formatInteiro, formatLitros, somarDias } from '@cbh/shared';
import { api, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import { useEstado } from '../lib/dados';
import type { EstadoAtual, ItemQuadro, ResumoMovimento, ResumoQuadro } from '../lib/tipos';
import { AcoesVeiculo } from '../components/AcoesVeiculo';
import { DetalheAbastecimento } from '../components/DetalheAbastecimento';
import { IcBomba, IcCheck, IcDesfazer, IcDownload, IcLixo, IcSeta, IcVoltar } from '../components/Icones';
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
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold mr-auto">Movimentos</h1>
        <a className="btn btn-soft" href={`/api/relatorios/R1?de=${f.de}&ate=${f.ate}&formato=xlsx`} download data-testid="exportar-movimentos"><IcDownload /> Exportar XLSX</a>
      </div>

      {admin && estado.data?.pode_abrir && (
        <div className="card card-pad flex flex-wrap items-center gap-3 border-2 border-accent">
          <p className="flex-1 font-semibold">Nenhum movimento aberto. O de hoje ({formatDataBR(estado.data.data_referencia_atual)}) ainda não foi aberto.</p>
          <button className="btn btn-primary" disabled={abrir.isPending} onClick={() => abrir.mutate()} data-testid="admin-abrir">Abrir movimento de {formatDataBR(estado.data.data_referencia_atual)}</button>
        </div>
      )}

      <section className="card card-pad flex flex-wrap items-end gap-3" aria-label="Filtros" data-testid="filtros-movimentos">
        <label className="flex flex-col gap-1">
          <span className="campo-label !mb-0">De (data e hora)</span>
          <input type="datetime-local" className="input !min-h-11" value={f.de} max={f.ate} onChange={(e) => setF({ ...f, de: e.target.value })} data-testid="filtro-de" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="campo-label !mb-0">Até (data e hora)</span>
          <input type="datetime-local" className="input !min-h-11" value={f.ate} min={f.de} onChange={(e) => setF({ ...f, ate: e.target.value })} data-testid="filtro-ate" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="campo-label !mb-0">Situação</span>
          <select className="input !min-h-11" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} data-testid="filtro-status">
            <option value="">Todos</option>
            <option value="ABERTO">Aberto</option>
            <option value="FECHADO">Fechado</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="campo-label !mb-0">Operador (iniciou ou fechou)</span>
          <select className="input !min-h-11" value={f.usuario} onChange={(e) => setF({ ...f, usuario: e.target.value })} data-testid="filtro-operador">
            <option value="">Todos</option>
            {usuarios.data?.filter((u) => u.perfil !== 'CONFERENTE').map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
          </select>
        </label>
        <p className="basis-full text-xs text-muted -mt-1 order-last">Com hora, entram os movimentos <b>iniciados</b> dentro do intervalo — ex.: de 07/12 17:00 até 08/12 05:00 traz exatamente o movimento da noite de 07/12.</p>
        <div className="flex flex-wrap gap-2">
          <button className="chip" onClick={() => periodo(7)}>7 dias</button>
          <button className="chip" onClick={() => periodo(30)}>30 dias</button>
          <button className="chip" onClick={() => periodo(90)}>90 dias</button>
        </div>
      </section>

      <section className="card overflow-x-auto">
        {movs.isLoading ? (
          <div className="skeleton h-40 m-4" />
        ) : !lista.length ? (
          <p className="p-4 text-muted" data-testid="lista-vazia">Nenhum movimento com esses filtros.</p>
        ) : (
          <>
          {/* celular: cartões */}
          <ul className="tab:hidden divide-y divide-[var(--border)]" data-testid="cartoes-movimentos">
            {lista.map((m) => (
              <li key={m.id}>
                <button className="w-full text-left p-3 flex items-center gap-3" onClick={() => nav(`/movimento?id=${m.id}`)} data-testid="cartao-movimento">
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
            <li className="p-3 text-sm font-semibold">{lista.length} movimento(s) · {formatInteiro(tot.ab)} abastecidos · {formatInteiro(tot.nao)} não abast. · {formatLitros(tot.diesel)} L diesel</li>
          </ul>
          <table className="tabela hidden tab:table" data-testid="tabela-movimentos">
            <thead>
              <tr><th>Data</th><th>Situação</th><th>Iniciou</th><th>Fechou</th><th className="n">Abastecidos</th><th className="n">Não abast.</th><th className="n">Pendentes</th><th className="n">Diesel (L)</th><th className="n">ARLA (L)</th><th></th></tr>
            </thead>
            <tbody>
              {lista.map((m) => (
                <tr key={m.id} className="clicavel" onClick={() => nav(`/movimento?id=${m.id}`)} data-testid="linha-movimento">
                  <td className="num text-lg whitespace-nowrap">{formatDataBR(m.data_referencia, true)}</td>
                  <td>
                    <span className={`pill ${m.status === 'ABERTO' ? 'pill-ok' : 'pill-muted'}`}>{m.status === 'ABERTO' ? 'Aberto' : 'Fechado'}</span>
                    {m.atrasado && <span className="pill pill-bad ml-1">+24 h</span>}
                  </td>
                  <td className="text-sm whitespace-nowrap">{m.aberto_por_nome}<span className="text-muted"> · {formatHoraBR(m.aberto_em)}</span></td>
                  <td className="text-sm whitespace-nowrap">{m.fechado_em ? <>{m.fechado_por_nome ?? '—'}<span className="text-muted"> · {formatDataHoraCurta(m.fechado_em, m.data_referencia)}</span></> : <span className="text-muted">—</span>}</td>
                  <td className="n">{formatInteiro(m.abastecidos)}</td>
                  <td className={`n ${m.nao_abastecidos ? 'text-bad font-semibold' : ''}`}>{formatInteiro(m.nao_abastecidos)}</td>
                  <td className="n">{m.pendentes ? formatInteiro(m.pendentes) : '—'}</td>
                  <td className="n">{formatLitros(m.diesel_l)}</td>
                  <td className="n">{formatLitros(m.arla_l)}</td>
                  <td className="text-right"><IcSeta tamanho={18} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={4}>{lista.length} movimento(s)</td>
                <td className="n">{formatInteiro(tot.ab)}</td>
                <td className="n">{formatInteiro(tot.nao)}</td>
                <td></td>
                <td className="n">{formatLitros(tot.diesel)}</td>
                <td className="n">{formatLitros(tot.arla)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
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
  const aberto = m?.status === 'ABERTO';
  const r = det.data?.quadro.resumo;
  const estadoParaFechar: EstadoAtual | null = det.data && m ? { agora: '', data_referencia_atual: m.data_referencia, movimento: m, pode_abrir: false, ultimo: null, quadro: det.data.quadro } : null;
  const ativoAtual = ativo ? { ...ativo, item: itens.find((i) => i.veiculo_id === ativo.item.veiculo_id) ?? ativo.item } : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-ghost btn-sm" onClick={() => nav('/movimento')} data-testid="voltar-movimentos"><IcVoltar /> Movimentos</button>
        <span className="mr-auto" />
        {m && <a className="btn btn-soft btn-sm" href={`/api/relatorios/R2?de=${m.data_referencia}&ate=${m.data_referencia}&formato=xlsx`} download data-testid="exportar-movimento"><IcDownload /> Lançamentos (XLSX)</a>}
        {m && <a className="btn btn-soft btn-sm" href={`/api/relatorios/R3?de=${m.data_referencia}&ate=${m.data_referencia}&formato=xlsx`} download><IcDownload /> Não abastecidos (XLSX)</a>}
      </div>

      {!m ? (
        det.isError ? <p className="card card-pad">Movimento não encontrado.</p> : <div className="skeleton h-40" />
      ) : (
        <>
          <section className="card card-pad grid gap-4 tab:grid-cols-[1fr_auto] items-center">
            <div>
              <p className="flex items-center gap-2 flex-wrap">
                <span className="num text-3xl">{formatDataBR(m.data_referencia, true)}</span>
                <span className={`pill ${aberto ? 'pill-ok' : 'pill-muted'}`}>{aberto ? 'Aberto' : 'Fechado'}</span>
                {m.atrasado && <span className="pill pill-bad" title="Aberto há mais de 24 h">aberto há mais de 24 h</span>}
              </p>
              <p className="text-sm text-muted mt-1">
                Aberto por <b className="text-fg">{m.aberto_por_nome}</b> em {formatDataHoraBR(m.aberto_em)}
                {m.fechado_em && <> · fechado por <b className="text-fg">{m.fechado_por_nome ?? 'sistema'}</b> em {formatDataHoraBR(m.fechado_em)}</>}
              </p>
            </div>
            {admin && <div className="flex flex-wrap items-center gap-2">
              {aberto ? (
                <>
                  <span className={`text-sm font-semibold ${r?.pendentes ? 'text-muted' : 'text-ok'}`}>{r?.pendentes ? `Faltam ${r.pendentes} sem conferência` : 'Frota toda conferida'}</span>
                  <button className="btn btn-primary" onClick={() => setFechar(true)} data-testid="admin-fechar">Fechar movimento</button>
                </>
              ) : (
                <button className="btn btn-ghost" onClick={() => setReabrir(true)} data-testid="admin-reabrir"><IcDesfazer /> Reabrir</button>
              )}
              <button className="btn btn-ghost text-bad" onClick={() => setExcluir(true)} data-testid="admin-excluir"><IcLixo /> Excluir</button>
            </div>}
          </section>

          <div className="flex gap-2 overflow-x-auto" role="tablist">
            {(
              [
                ['PENDENTE', 'Pendentes'],
                ['ABASTECIDO', 'Abastecidos'],
                ['NAO_ABASTECIDO', 'Não abastecidos'],
              ] as [Aba, string][]
            ).map(([k, rot]) => (
              <button key={k} role="tab" aria-selected={abaAtual === k} className="chip shrink-0" aria-pressed={abaAtual === k} onClick={() => setAba(k)} data-testid={`aba-${k}`}>
                {rot} <span className="num text-base">{porAba(k).length}</span>
              </button>
            ))}
          </div>

          <section className="card overflow-x-auto">
            {abaAtual === 'PENDENTE' && (
              <table className="tabela">
                <thead><tr><th>Nº</th><th>Modelo</th><th className="n">Tanque</th><th>Última roleta</th><th></th></tr></thead>
                <tbody>
                  {porAba('PENDENTE').map((i) => (
                    <tr key={i.veiculo_id}>
                      <td className="num text-lg">{i.numero_ordem}{i.diario_obrigatorio && <span className="ml-1 inline-block w-2 h-2 rounded-full bg-bad align-middle" />}</td>
                      <td className="text-sm">{i.modelo}</td>
                      <td className="n">{formatLitros(i.tanque_diesel_l)} L</td>
                      <td>{i.ultima_roleta !== null && i.ultima_roleta !== undefined ? formatInteiro(i.ultima_roleta) : '—'}</td>
                      <td className="text-right whitespace-nowrap">
                        {admin && aberto && (
                          <>
                            <button className="btn btn-ghost btn-sm mr-1" onClick={() => nav(`/lancar?veiculo=${i.veiculo_id}`)}><IcBomba tamanho={18} /> Lançar</button>
                            <button className="btn btn-soft btn-sm" onClick={() => setAtivo({ item: i, nao: true })}>Não abasteceu</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!porAba('PENDENTE').length && <tr><td colSpan={5} className="text-ok font-semibold"><IcCheck className="inline" /> Nenhum pendente.</td></tr>}
                </tbody>
              </table>
            )}
            {abaAtual === 'ABASTECIDO' && (
              <table className="tabela">
                <thead><tr><th>Nº</th><th>Hora</th><th className="n">Diesel</th><th className="n">ARLA</th><th className="n">Roleta</th><th className="n">Pass.</th><th>Abastecedor</th><th>Flags</th></tr></thead>
                <tbody>
                  {porAba('ABASTECIDO').map((i) => (
                    <tr key={i.veiculo_id} className="clicavel" onClick={() => i.abastecimento_id && setDetalhe(i.abastecimento_id)}>
                      <td className="num text-lg">{i.numero_ordem}{!i.na_lista && <span className="text-xs text-muted"> (fora da lista)</span>}</td>
                      <td>{formatHoraBR(i.hora)}</td>
                      <td className="n">{formatLitros(i.diesel_l)}</td>
                      <td className="n">{i.usa_arla ? formatLitros(i.arla_l) : '—'}</td>
                      <td className="n">{i.roleta !== null && i.roleta !== undefined ? formatInteiro(i.roleta) : i.roleta_nao_lida_motivo ? 'não lida' : '—'}</td>
                      <td className="n">{i.passageiros !== null && i.passageiros !== undefined ? formatInteiro(i.passageiros) : '—'}</td>
                      <td>{i.abastecedor}</td>
                      <td className="text-xs">{i.flags?.length ? <span className="pill pill-warn">{i.flags.length}</span> : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {abaAtual === 'NAO_ABASTECIDO' && (
              <table className="tabela">
                <thead><tr><th>Nº</th><th>Motivo</th><th>Ciência</th><th>Hora</th><th className="n">Roleta</th><th></th></tr></thead>
                <tbody>
                  {porAba('NAO_ABASTECIDO').map((i) => (
                    <tr key={i.veiculo_id}>
                      <td className="num text-lg">{i.numero_ordem}</td>
                      <td><span className="font-bold text-bad">NÃO ABASTECIDO</span> · {i.motivo}{i.observacao ? <span className="block text-xs text-muted">{i.observacao}</span> : null}</td>
                      <td>{i.ciencia_por_nome}</td>
                      <td>{formatHoraBR(i.ciencia_em)}</td>
                      <td className="n">{i.roleta !== null && i.roleta !== undefined ? formatInteiro(i.roleta) : 'não lida'}</td>
                      <td className="text-right whitespace-nowrap">
                        {admin && aberto && (
                          <>
                            <button className="btn btn-ghost btn-sm mr-1" onClick={() => nav(`/lancar?veiculo=${i.veiculo_id}`)}>Chegou</button>
                            <button className="btn btn-soft btn-sm" disabled={desfazer.isPending} onClick={() => desfazer.mutate(i.veiculo_id)}><IcDesfazer tamanho={18} /> Desfazer</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}

      {ativoAtual && m && <AcoesVeiculo key={ativoAtual.item.veiculo_id + ativoAtual.item.situacao} item={ativoAtual.item} movimentoId={m.id} movimentoAberto={admin && aberto} iniciarEmNao={ativoAtual.nao} origem="movimento" aoFechar={() => setAtivo(null)} />}
      {detalhe && <DetalheAbastecimento id={detalhe} aoFechar={() => setDetalhe(null)} />}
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
