import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FLAG_LABEL, formatHoraBR, formatInteiro, formatLitros, TIPO_LABEL, type Flag } from '@cbh/shared';
import { api, ApiError, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import { useEstado } from '../lib/dados';
import type { ItemQuadro } from '../lib/tipos';
import { CampoRoleta, camposLeitura, Info, leituraValida, leituraVazia, type EstadoLeitura } from './Campos';
import { ConferirDepois } from './ConferirDepois';
import { ConcluirLancamento } from './ConcluirLancamento';
import { DetalheAbastecimento } from './DetalheAbastecimento';
import { IcAlerta, IcBomba, IcCheck, IcDesfazer, IcOlho } from './Icones';
import { Sheet } from './Sheet';
import { useToast } from './Toast';

interface Props {
  item: ItemQuadro | null;
  movimentoId: string;
  movimentoAberto: boolean;
  aoFechar: () => void;
  origem?: string;
  /** abre direto no passo "Não abasteceu" */
  iniciarEmNao?: boolean;
}

export function AcoesVeiculo({ item, movimentoId, movimentoAberto, aoFechar, origem = 'painel', iniciarEmNao }: Props) {
  const [passo, setPasso] = useState<'resumo' | 'nao' | 'detalhe' | 'concluir'>(iniciarEmNao ? 'nao' : 'resumo');
  if (!item) return null;
  if (passo === 'detalhe' && item.abastecimento_id) return <DetalheAbastecimento id={item.abastecimento_id} aoFechar={aoFechar} />;
  return (
    <Sheet aberto aoFechar={aoFechar} id="resumo-veiculo" titulo={<VeiculoTitulo item={item} />}>
      {passo === 'resumo' ? (
        <Resumo item={item} movimentoId={movimentoId} aberto={movimentoAberto} origem={origem} aoNao={() => setPasso('nao')} aoDetalhe={() => setPasso('detalhe')} aoConcluir={() => setPasso('concluir')} aoFechar={aoFechar} />
      ) : passo === 'concluir' ? (
        <ConcluirLancamento item={item} aoVoltar={() => setPasso('resumo')} aoConcluir={aoFechar} />
      ) : (
        <NaoAbasteceu item={item} movimentoId={movimentoId} aoVoltar={() => setPasso('resumo')} aoConcluir={aoFechar} />
      )}
    </Sheet>
  );
}

function VeiculoTitulo({ item }: { item: ItemQuadro }) {
  return (
    <span className="flex items-center gap-2 flex-wrap">
      <span className="num text-3xl">{item.numero_ordem}</span>
      {item.situacao === 'ABASTECIDO' && (item.a_concluir?.length ? <span className="pill pill-conc" data-testid="pill-concluir">Falta concluir</span> : <span className="pill pill-ok">Abastecido</span>)}
      {!!item.rodizio?.aguardando?.length && <span className="pill pill-conf">Falta conferir</span>}
      {item.situacao === 'NAO_ABASTECIDO' && <span className="pill pill-bad">NÃO ABASTECIDO</span>}
      {item.situacao === 'PENDENTE' && <span className="pill pill-muted">Falta</span>}
      {item.diario_obrigatorio && <span className="pill pill-warn">Diário obrigatório</span>}
    </span>
  );
}

function Resumo({ item, movimentoId, aberto, origem, aoNao, aoDetalhe, aoConcluir, aoFechar }: { item: ItemQuadro; movimentoId: string; aberto: boolean; origem: string; aoNao: () => void; aoDetalhe: () => void; aoConcluir: () => void; aoFechar: () => void }) {
  const nav = useNavigate();
  const { usuario, admin, conferente, config } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const desfazer = useMutation({
    mutationFn: () => api(`/api/movimentos/${movimentoId}/veiculos/${item.veiculo_id}`, { method: 'PATCH', json: { situacao: 'PENDENTE' } }),
    onSuccess: () => {
      toast(`${item.numero_ordem} voltou para pendente`, 'info');
      qc.invalidateQueries();
      aoFechar();
    },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });
  const lancar = () => nav(`/lancar?veiculo=${item.veiculo_id}&de=${origem}`);
  const minutos = item.ciencia_em ? (Date.now() - new Date(item.ciencia_em).getTime()) / 60_000 : 999;
  const noPlantao = useEstado().data?.corrige_no_plantao === true;
  const faltam = item.situacao === 'ABASTECIDO' ? item.a_concluir ?? [] : [];
  const conferir = aberto && !conferente && item.situacao === 'ABASTECIDO' && item.abastecimento_id ? config.campos_extras.filter((c) => item.rodizio?.aguardando?.includes(c.id)) : [];
  const cs = config.campos_sistema;
  const nomeCampo = (c: string) => cs[c as keyof typeof cs]?.rotulo ?? c;
  const podeConcluir = aberto && faltam.length > 0 && !conferente && !!item.abastecimento_id;
  const podeDesfazer = aberto && (admin || (item.ciencia_por === usuario?.id && (minutos <= config.janela_correcao_min || noPlantao)));

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 card-pad bg-surface-2 rounded-[var(--r-sm)]">
        <Info rotulo="Modelo">{item.modelo || TIPO_LABEL[item.tipo]}</Info>
        <Info rotulo="Tanque diesel">{formatLitros(item.tanque_diesel_l)} L</Info>
        {item.usa_arla && <Info rotulo="Tanque ARLA">{item.tanque_arla_l ? `${formatLitros(item.tanque_arla_l)} L` : '—'}</Info>}
        {item.usa_roleta && <Info rotulo="Última roleta">{item.ultima_roleta !== null && item.ultima_roleta !== undefined ? formatInteiro(item.ultima_roleta) : '—'}</Info>}
      </dl>

      {item.situacao === 'PENDENTE' && (
        <>
          {item.diario_obrigatorio && (
            <p className="pill-warn rounded-[var(--r-sm)] p-3 text-sm font-semibold flex gap-2"><IcAlerta className="shrink-0" /> Veículo de abastecimento diário obrigatório (600 L): não deveria ficar sem abastecer.</p>
          )}
          {aberto ? (
            <div className="flex flex-col gap-2">
              <button className="btn btn-primary btn-lg btn-block" onClick={lancar} data-testid="btn-lancar-veiculo"><IcBomba /> Lançar abastecimento</button>
              <button className="btn btn-ghost btn-block" onClick={aoNao} data-testid="btn-nao-abasteceu">Não abasteceu neste movimento</button>
            </div>
          ) : (
            <p className="text-muted">Movimento fechado.</p>
          )}
        </>
      )}

      {item.situacao === 'ABASTECIDO' && (
        <>
          {conferir.map((c) => <ConferirDepois key={c.id} item={item} campo={c} aoConcluir={aoFechar} />)}
          <dl className="grid grid-cols-2 gap-3">
            <Info rotulo="Lançado por">{item.abastecedor}</Info>
            <Info rotulo="Hora">{formatHoraBR(item.hora)}</Info>
            <Info rotulo={cs.diesel.rotulo}>{item.diesel_l !== null && item.diesel_l !== undefined ? `${formatLitros(item.diesel_l)} L` : '—'}</Info>
            {item.usa_arla && <Info rotulo={cs.arla.rotulo}>{item.arla_l !== null && item.arla_l !== undefined ? `${formatLitros(item.arla_l)} L` : '—'}</Info>}
            {item.usa_roleta && <Info rotulo="Roleta">{item.roleta !== null && item.roleta !== undefined ? formatInteiro(item.roleta) : item.roleta_nao_lida_motivo ? 'Não lida' : '—'}</Info>}
            {item.passageiros !== null && item.passageiros !== undefined && <Info rotulo="Passageiros (Δ)">{formatInteiro(item.passageiros)}</Info>}
          </dl>
          {!!item.flags?.length && <Flags flags={item.flags} />}
          {faltam.length > 0 && (
            <p className="rounded-[var(--r-sm)] border-2 border-conc p-3 text-sm font-semibold flex gap-2" data-testid="aviso-concluir">
              <IcAlerta className="shrink-0 text-conc" /> Falta concluir: {faltam.map(nomeCampo).join(', ')}.
            </p>
          )}
          {podeConcluir ? (
            <button className="btn btn-primary btn-lg btn-block" onClick={aoConcluir} data-testid="btn-concluir-lancamento"><IcCheck /> Concluir lançamento</button>
          ) : (admin || conferente || item.abastecedor_id === usuario?.id) && item.abastecimento_id && (
            <button className="btn btn-soft btn-block" onClick={aoDetalhe} data-testid="btn-ver-lancamento"><IcOlho /> Ver lançamento{item.abastecedor_id === usuario?.id ? ' / corrigir' : ''}</button>
          )}
        </>
      )}

      {item.situacao === 'NAO_ABASTECIDO' && (
        <>
          <div className="rounded-[var(--r-sm)] border-2 border-bad p-3 flex flex-col gap-1.5 listra-perigo">
            <p className="font-bold text-bad text-lg">NÃO ABASTECIDO · {item.motivo}</p>
            {item.observacao && <p>“{item.observacao}”</p>}
            <p className="text-sm">Ciência: <b>{item.ciencia_por_nome}</b> às {formatHoraBR(item.ciencia_em)}</p>
            {item.usa_roleta && <p className="text-sm">Roleta: <b className="num text-base">{item.roleta !== null && item.roleta !== undefined ? formatInteiro(item.roleta) : `não lida (${item.roleta_nao_lida_motivo})`}</b></p>}
            {item.lote_id && <p className="text-xs text-muted">Marcado em lote</p>}
          </div>
          {aberto && (
            <div className="flex flex-col gap-2">
              <button className="btn btn-primary btn-lg btn-block" onClick={lancar} data-testid="btn-chegou"><IcBomba /> Chegou: lançar abastecimento</button>
              {podeDesfazer && (
                <button className="btn btn-ghost btn-block" disabled={desfazer.isPending} onClick={() => desfazer.mutate()} data-testid="btn-desfazer">
                  <IcDesfazer /> Desfazer marcação
                </button>
              )}
            </div>
          )}
        </>
      )}
      {admin && <a className="text-sm font-semibold underline text-muted text-center" href={`/cadastros/veiculos?historico=${item.veiculo_id}`} onClick={(e) => { e.preventDefault(); nav(`/cadastros/veiculos?historico=${item.veiculo_id}`); }}>Histórico do veículo</a>}
    </div>
  );
}

export function Flags({ flags }: { flags: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {[...new Set(flags)].map((f) => (
        <span key={f} className={`pill ${f === 'EDITADO' ? 'pill-muted' : 'pill-warn'}`}>{FLAG_LABEL[f as Flag] ?? f}</span>
      ))}
    </div>
  );
}

function NaoAbasteceu({ item, movimentoId, aoVoltar, aoConcluir }: { item: ItemQuadro; movimentoId: string; aoVoltar: () => void; aoConcluir: () => void }) {
  const { config, usuario } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const [motivo, setMotivo] = useState('');
  const [obs, setObs] = useState('');
  const [ciencia, setCiencia] = useState(false);
  const [leitura, setLeitura] = useState<EstadoLeitura>(leituraVazia());
  const [erro, setErro] = useState<string | null>(null);
  const textoCiencia = `Estou ciente de que o ${item.numero_ordem} não foi abastecido neste movimento`;
  const roletaOk = !item.usa_roleta || leituraValida(leitura, item.ultima_roleta, config.roleta_salto_max);
  const pode = !!motivo && ciencia && roletaOk;

  const m = useMutation({
    mutationFn: () =>
      api(`/api/movimentos/${movimentoId}/veiculos/${item.veiculo_id}`, {
        method: 'PATCH',
        json: { situacao: 'NAO_ABASTECIDO', motivo_id: motivo, ciencia, observacao: obs || null, ...(item.usa_roleta ? camposLeitura(leitura) : {}) },
      }),
    onSuccess: () => {
      toast(`${item.numero_ordem} marcado como NÃO ABASTECIDO`, 'info');
      qc.invalidateQueries();
      aoConcluir();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.codigo === 'VEICULO_JA_CONFERIDO') {
        toast(e.message, 'erro');
        qc.invalidateQueries();
        aoConcluir();
        return;
      }
      setErro(mensagemErro(e));
    },
  });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (pode) m.mutate();
      }}
    >
      <h3 className="text-lg font-bold -mt-1">Não abasteceu neste movimento</h3>
      {item.diario_obrigatorio && (
        <p className="pill-warn rounded-[var(--r-sm)] p-3 text-sm font-semibold flex gap-2"><IcAlerta className="shrink-0" /> Veículo de 600 L: não deveria ficar sem abastecer. Isso gera alerta crítico para o administrador.</p>
      )}
      <fieldset>
        <legend className="campo-label">Motivo</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup">
          {config.motivos.map((mo) => (
            <button type="button" key={mo.id} className="chip" aria-pressed={motivo === mo.id} onClick={() => setMotivo(mo.id)} data-testid="motivo">
              {mo.descricao}
            </button>
          ))}
        </div>
      </fieldset>
      {item.usa_roleta && <CampoRoleta id="roleta-nao" l={leitura} set={setLeitura} anterior={item.ultima_roleta} anteriorData={item.ultima_roleta_data} />}
      <div>
        <label className="campo-label" htmlFor="obs-nao">Observação <span className="text-muted font-normal">(opcional)</span></label>
        <textarea id="obs-nao" className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} maxLength={500} />
      </div>
      <label className="check">
        <input type="checkbox" checked={ciencia} onChange={(e) => setCiencia(e.target.checked)} data-testid="ciencia" />
        <span className="font-semibold">{textoCiencia}</span>
      </label>
      {ciencia && <p className="text-sm text-muted -mt-2">Fica registrado: <b>{usuario?.nome}</b>, {formatHoraBR(new Date())}</p>}
      {erro && <p className="campo-erro" role="alert">{erro}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" onClick={aoVoltar}>Voltar</button>
        <button type="submit" className="btn btn-bad flex-1" disabled={!pode || m.isPending} data-testid="confirmar-nao">
          Marcar NÃO ABASTECIDO
        </button>
      </div>
    </form>
  );
}
