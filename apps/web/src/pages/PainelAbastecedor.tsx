import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatDataBR, formatHoraBR } from '@cbh/shared';
import { api, ApiError, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import { useEstado } from '../lib/dados';
import type { EstadoAtual, ItemQuadro, ResumoMovimento } from '../lib/tipos';
import { AcoesVeiculo } from '../components/AcoesVeiculo';
import { IcAlerta, IcBomba, IcCheck, IcDesfazer, IcSelecao } from '../components/Icones';
import { LoteSheet } from '../components/LoteSheet';
import { Progresso } from '../components/Progresso';
import { LegendaQuadro, Quadro } from '../components/Quadro';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';

/** T09 — Painel / quadro da frota (tela inicial do abastecedor). Três estados: sem movimento, aberto, fechado. */
export function PainelAbastecedor() {
  const estado = useEstado();
  if (estado.isLoading || !estado.data) return <Carregando />;
  const e = estado.data;
  if (!e.movimento) return <SemMovimento e={e} />;
  return <MovimentoQuadro e={e} />;
}

export function Carregando() {
  return (
    <div className="flex flex-col gap-3">
      <div className="skeleton h-9 w-2/3" />
      <div className="skeleton h-4 w-full" />
      <div className="skeleton h-80 w-full" />
    </div>
  );
}

export function ResumoUltimo({ u }: { u: ResumoMovimento | null }) {
  if (!u) return <p className="text-muted">Nenhum movimento anterior.</p>;
  return (
    <div className="card card-pad">
      <h3 className="font-bold mb-2">Último movimento · <span className="num text-lg">{formatDataBR(u.data_referencia)}</span></h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Abriu</dt>
        <dd>{u.aberto_por_nome} às {formatHoraBR(u.aberto_em)}</dd>
        <dt className="text-muted">Fechou</dt>
        <dd>{u.fechado_por_nome ?? '—'}{u.fechado_em ? ` às ${formatHoraBR(u.fechado_em)}` : ''}</dd>
        <dt className="text-muted">Abastecidos</dt>
        <dd className="num text-base">{u.abastecidos}</dd>
        <dt className="text-muted">Não abastecidos</dt>
        <dd className="num text-base">{u.nao_abastecidos}</dd>
      </dl>
    </div>
  );
}

function SemMovimento({ e }: { e: EstadoAtual }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const data = formatDataBR(e.data_referencia_atual);
  const n = e.quadro?.resumo.total ?? 0;
  const abrir = useMutation({
    mutationFn: () => api('/api/movimentos/abrir', { method: 'POST' }),
    onSuccess: () => {
      toast(`Movimento de ${data} aberto`, 'sucesso');
      setConfirmar(false);
      qc.invalidateQueries();
    },
    onError: (err) => {
      setConfirmar(false);
      setErro(mensagemErro(err));
      qc.invalidateQueries({ queryKey: ['estado'] });
    },
  });
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-muted font-semibold uppercase tracking-wide text-sm">Sem movimento aberto</p>
        <h1 className="text-3xl font-bold">Movimento de <span className="num text-[1.2em]">{data}</span></h1>
      </div>
      {erro && (
        <div className="card card-pad border-bad border-2 flex gap-3 items-start" role="alert" data-testid="erro-abrir">
          <IcAlerta className="text-bad shrink-0" />
          <p className="font-semibold">{erro}</p>
        </div>
      )}
      <button className="btn btn-primary btn-lg btn-block !min-h-[72px] !text-xl" onClick={() => { setErro(null); setConfirmar(true); }} data-testid="btn-abrir">
        Abrir movimento de {data}
      </button>
      {e.reabrivel && (
        <div className="flex flex-wrap items-center gap-3 -mt-2" data-testid="reabrir-anterior">
          <p className="text-sm text-muted flex-1 min-w-56">Precisa corrigir o movimento de {formatDataBR(e.reabrivel.data_referencia)}? Dá para reabrir enquanto o de hoje não for aberto.</p>
          <ReabrirNoPlantao movimentoId={e.reabrivel.id} data={e.reabrivel.data_referencia} />
        </div>
      )}
      <div className="grid gap-4 desk:grid-cols-[1fr_320px]">
        <div className="card card-pad">
          <p className="font-semibold mb-3">{n} veículos entram no movimento</p>
          {e.quadro && <Quadro itens={e.quadro.itens} desabilitado />}
        </div>
        <ResumoUltimo u={e.ultimo} />
      </div>
      <Sheet aberto={confirmar} aoFechar={() => setConfirmar(false)} titulo={`Abrir o movimento de ${data}?`} id="confirma-abrir">
        <p className="mb-4">Os <b>{n}</b> veículos da lista diária entram como pendentes (cinza). O movimento fica aberto até ser fechado — mesmo depois da meia-noite ou na troca de operador — e só fecha quando todos estiverem abastecidos ou marcados como não abastecidos, com a roleta anotada.</p>
        <div className="flex gap-2">
          <button className="btn btn-ghost" onClick={() => setConfirmar(false)}>Cancelar</button>
          <button className="btn btn-primary flex-1" disabled={abrir.isPending} onClick={() => abrir.mutate()} data-testid="confirmar-abrir">Abrir movimento</button>
        </div>
      </Sheet>
    </div>
  );
}

export function MovimentoQuadro({ e }: { e: EstadoAtual }) {
  const { config } = useApp();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const mov = e.movimento!;
  const aberto = mov.status === 'ABERTO';
  const itensTodos = e.quadro?.itens ?? [];
  const itens = useMemo(() => itensTodos.filter((i) => i.na_lista || config.aparencia.mostrar_maquinas_no_quadro), [itensTodos, config.aparencia.mostrar_maquinas_no_quadro]);
  const r = e.quadro!.resumo;
  const [ativo, setAtivo] = useState<ItemQuadro | null>(null);
  const [iniciarNao, setIniciarNao] = useState(false);
  const [selecionando, setSelecionando] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [lote, setLote] = useState(false);
  const [fechar, setFechar] = useState(false);
  const destacar = params.get('ok');

  useEffect(() => {
    if (destacar) {
      const t = setTimeout(() => setParams({}, { replace: true }), 1200);
      return () => clearTimeout(t);
    }
  }, [destacar, setParams]);

  // Esc sai do modo seleção
  useEffect(() => {
    if (!selecionando) return;
    const f = (ev: KeyboardEvent) => ev.key === 'Escape' && !lote && sairSelecao();
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [selecionando, lote]);

  // se alguém lançou um dos selecionados em outro aparelho, tira da seleção
  useEffect(() => {
    if (!sel.size) return;
    const pend = new Set(itensTodos.filter((i) => i.situacao === 'PENDENTE').map((i) => i.veiculo_id));
    const filtrado = new Set([...sel].filter((id) => pend.has(id)));
    if (filtrado.size !== sel.size) setSel(filtrado);
  }, [itensTodos]); // eslint-disable-line react-hooks/exhaustive-deps

  // item ativo sempre com os dados mais novos
  const ativoAtual = ativo ? itensTodos.find((i) => i.veiculo_id === ativo.veiculo_id) ?? ativo : null;

  const sairSelecao = () => {
    setSelecionando(false);
    setSel(new Set());
  };
  const alternar = (i: ItemQuadro) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(i.veiculo_id)) n.delete(i.veiculo_id);
      else n.add(i.veiculo_id);
      return n;
    });

  const selecionadosItens = itensTodos.filter((i) => sel.has(i.veiculo_id));
  const diariosPendentes = itens.filter((i) => i.diario_obrigatorio && i.situacao === 'PENDENTE');

  return (
    <div className="flex flex-col gap-4">
      {mov.atrasado && aberto && (
        <div className="card card-pad border-2 border-warn flex gap-3" role="alert" data-testid="aviso-atrasado">
          <IcAlerta className="text-warn shrink-0" />
          <p className="font-semibold">Este é o movimento de {formatDataBR(mov.data_referencia)}, aberto às {formatHoraBR(mov.aberto_em)} e ainda não fechado. Confira os que faltam e feche-o para abrir o próximo.</p>
        </div>
      )}
      <section className="flex flex-col gap-2">
        <Progresso r={r} />
        {aberto ? (
          r.pendentes > 0 ? (
            <p className="text-muted">
              <b className="text-fg">Faltam {r.pendentes}</b> · você já lançou {r.meus}. {!selecionando && 'Toque num número cinza para lançar ou marcar que não abasteceu.'}
            </p>
          ) : (
            <div className="card card-pad border-2 border-ok flex flex-wrap items-center gap-3" data-testid="frota-conferida">
              <IcCheck className="text-ok" tamanho={28} />
              <p className="font-bold text-lg flex-1">Frota toda conferida</p>
              <button className="btn btn-primary btn-lg" onClick={() => setFechar(true)} data-testid="btn-fechar-destaque">Fechar movimento</button>
            </div>
          )
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-muted flex-1 min-w-56" data-testid="movimento-fechado">
              Movimento fechado {mov.fechado_por_nome ? `por ${mov.fechado_por_nome}` : ''} {mov.fechado_em ? `às ${formatHoraBR(mov.fechado_em)}` : ''}.{' '}
              {e.pode_reabrir ? 'Dá para reabrir para atualizar ou corrigir enquanto o próximo movimento não for aberto.' : 'Quadro final do dia (só leitura).'}
            </p>
            {e.pode_reabrir && <ReabrirNoPlantao movimentoId={mov.id} data={mov.data_referencia} />}
          </div>
        )}
      </section>

      <section className="card card-pad !p-2.5 tab:!p-[var(--pad)]">
        <Quadro
          itens={itens}
          selecionando={selecionando}
          selecionados={sel}
          destacar={destacar}
          aoTocar={(i) => { setIniciarNao(false); setAtivo(i); }}
          aoSegurar={aberto ? (i) => { setSelecionando(true); setSel(new Set([i.veiculo_id])); } : undefined}
          aoAlternar={alternar}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <LegendaQuadro />
          <div className="flex flex-wrap gap-2">
            {aberto && !selecionando && (
              <button className="btn btn-ghost btn-sm" onClick={() => nav('/lancar?maquinas=1')} data-testid="btn-lancar-maquina" title="Máquinas e veículos fora da lista não aparecem no quadro"><IcBomba tamanho={18} /> Máquina / fora da lista</button>
            )}
            {aberto && r.pendentes > 0 && !selecionando && (
              <button className="btn btn-ghost btn-sm" onClick={() => setSelecionando(true)} data-testid="btn-selecionar-varios"><IcSelecao /> Selecionar vários</button>
            )}
          </div>
        </div>
      </section>

      {aberto && diariosPendentes.length > 0 && (
        <div className="card card-pad flex gap-3 items-start border-l-4 !border-l-bad">
          <IcAlerta className="text-bad shrink-0" />
          <p>
            <b>Abastecimento diário obrigatório (600 L) ainda faltando:</b>{' '}
            <span className="num text-base">{diariosPendentes.map((i) => i.numero_ordem).join(', ')}</span>
          </p>
        </div>
      )}

      {/* rodapé: seleção múltipla ou fechar */}
      {aberto && selecionando && (
        <div className="rodape-fixo" data-testid="barra-selecao">
          <div className="flex gap-2">
            <button className="btn btn-ghost" onClick={sairSelecao}>Cancelar</button>
            <button className="btn btn-bad flex-1" disabled={!sel.size} onClick={() => setLote(true)} data-testid="btn-nao-abasteceram">Não abasteceram ({sel.size})</button>
          </div>
        </div>
      )}
      {aberto && !selecionando && r.pendentes > 0 && (
        <div className="rodape-fixo">
          <div>
            <button className="btn btn-soft btn-block" onClick={() => setFechar(true)} data-testid="btn-fechar">Fechar movimento · faltam {r.pendentes}</button>
          </div>
        </div>
      )}

      {ativoAtual && (
        <AcoesVeiculo
          key={ativoAtual.veiculo_id + ativoAtual.situacao}
          item={ativoAtual}
          movimentoId={mov.id}
          movimentoAberto={aberto}
          iniciarEmNao={iniciarNao}
          aoFechar={() => setAtivo(null)}
        />
      )}
      {lote && (
        <LoteSheet
          itens={selecionadosItens}
          movimentoId={mov.id}
          aoFechar={() => setLote(false)}
          aoRemover={(id) => setSel((s) => { const n = new Set(s); n.delete(id); if (!n.size) setLote(false); return n; })}
          aoConcluir={() => { setLote(false); sairSelecao(); }}
        />
      )}
      {fechar && (
        <FecharMovimento
          e={e}
          aoFechar={() => setFechar(false)}
          aoAbrirVeiculo={(i) => { setFechar(false); setIniciarNao(false); setAtivo(i); }}
          aoConcluir={() => { setFechar(false); nav('/'); }}
        />
      )}
    </div>
  );
}

export function FecharMovimento({ e, aoFechar, aoAbrirVeiculo, aoConcluir }: { e: EstadoAtual; aoFechar: () => void; aoAbrirVeiculo: (i: ItemQuadro) => void; aoConcluir: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const mov = e.movimento!;
  const itens = e.quadro!.itens.filter((i) => i.na_lista);
  const pendentes = itens.filter((i) => i.situacao === 'PENDENTE');
  const nao = itens.filter((i) => i.situacao === 'NAO_ABASTECIDO');
  const [erro, setErro] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => api(`/api/movimentos/${mov.id}/fechar`, { method: 'POST' }),
    onSuccess: () => {
      toast(`Movimento de ${formatDataBR(mov.data_referencia)} fechado`, 'sucesso');
      qc.invalidateQueries();
      aoConcluir();
    },
    onError: (err) => {
      setErro(err instanceof ApiError ? err.message : mensagemErro(err));
      qc.invalidateQueries({ queryKey: ['estado'] });
    },
  });
  return (
    <Sheet aberto aoFechar={aoFechar} id="fechar" titulo={pendentes.length ? `Faltam ${pendentes.length} sem conferência` : `Fechar o movimento de ${formatDataBR(mov.data_referencia)}`}>
      {pendentes.length ? (
        <div className="flex flex-col gap-3">
          <p>Para fechar, todo veículo precisa ter um desfecho: <b>abastecido</b> ou <b>não abastecido com motivo e ciência</b>. Toque num número para lançar ou marcar.</p>
          <div className="flex flex-wrap gap-2" data-testid="faltam-lista">
            {pendentes.map((i) => (
              <button key={i.veiculo_id} className="btn btn-ghost num !text-lg !min-h-12" onClick={() => aoAbrirVeiculo(i)}>{i.numero_ordem}</button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="card card-pad text-center"><p className="num text-4xl text-ok">{itens.length - nao.length}</p><p className="text-sm text-muted">abastecidos</p></div>
            <div className="card card-pad text-center"><p className="num text-4xl text-bad">{nao.length}</p><p className="text-sm text-muted">não abastecidos</p></div>
          </div>
          {nao.length > 0 && (
            <ul className="flex flex-col gap-1.5 max-h-64 overflow-y-auto">
              {nao.map((i) => (
                <li key={i.veiculo_id} className="text-sm border-l-4 border-bad pl-2">
                  <b className="num text-base">{i.numero_ordem}</b> · NÃO ABASTECIDO · {i.motivo} — ciência de {i.ciencia_por_nome} às {formatHoraBR(i.ciencia_em)}
                </li>
              ))}
            </ul>
          )}
          {erro && <p className="campo-erro" role="alert">{erro}</p>}
          <button className="btn btn-primary btn-lg btn-block" disabled={m.isPending} onClick={() => m.mutate()} data-testid="confirmar-fechar">Fechar movimento</button>
        </div>
      )}
    </Sheet>
  );
}

/** Abastecedor reabre o último movimento enquanto o próximo não foi aberto (Configurações > Movimento > Permissões). */
function ReabrirNoPlantao({ movimentoId, data }: { movimentoId: string; data: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const m = useMutation({
    mutationFn: () => api(`/api/movimentos/${movimentoId}/reabrir`, { method: 'POST', json: { justificativa: motivo.trim() } }),
    onSuccess: () => {
      toast('Movimento reaberto: toque num veículo ou em Resumo › Meus lançamentos para corrigir', 'sucesso');
      setAberto(false);
      setMotivo('');
      qc.invalidateQueries();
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
