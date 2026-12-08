import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDataBR, formatDataHoraBR, formatHoraBR, formatInteiro, formatLitros, parseDecimalBR } from '@cbh/shared';
import { api, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import { useEstado } from '../lib/dados';
import type { Abastecimento } from '../lib/tipos';
import { Flags } from './AcoesVeiculo';
import { Campo, CampoRoleta, camposLeitura, Info, leituraVazia, type EstadoLeitura } from './Campos';
import { IcCadeado, IcLapis, IcLixo } from './Icones';
import { Sheet } from './Sheet';
import { useToast } from './Toast';

const ROTULO_ACAO: Record<string, string> = {
  CRIAR: 'Lançado',
  CORRIGIR: 'Corrigido',
  EXCLUIR: 'Excluído',
};

export function DetalheAbastecimento({ id, aoFechar }: { id: string; aoFechar: () => void }) {
  const { admin, usuario, config } = useApp();
  const estado = useEstado();
  const q = useQuery({ queryKey: ['abastecimento', id], queryFn: () => api<Abastecimento>(`/api/abastecimentos/${id}`) });
  const [modo, setModo] = useState<'ver' | 'corrigir' | 'excluir'>('ver');
  const [fotoGrande, setFotoGrande] = useState(false);
  const a = q.data;
  const minutos = a ? (Date.now() - new Date(a.registrado_em).getTime()) / 60_000 : 0;
  // no plantão em curso (movimento aberto/reaberto) o abastecedor corrige os seus sem limite de minutos
  const noPlantao = !!a && !!estado.data?.corrige_no_plantao && estado.data.movimento?.id === a.movimento_id;
  const proprioNaJanela = !!a && a.usuario_id === usuario?.id && a.movimento_status === 'ABERTO' && (minutos <= config.janela_correcao_min || noPlantao);
  const podeCorrigir = admin || proprioNaJanela;

  return (
    <Sheet aberto aoFechar={aoFechar} largo id="detalhe-lancamento" titulo={a ? <span><span className="num text-3xl">{a.numero_ordem}</span> <span className="text-muted text-base font-semibold">· {formatDataBR(a.data_referencia)} às {formatHoraBR(a.registrado_em)}</span></span> : 'Lançamento'}>
      {!a ? (
        <div className="skeleton h-60" />
      ) : modo === 'corrigir' ? (
        <Corrigir a={a} aoFim={() => setModo('ver')} />
      ) : modo === 'excluir' ? (
        <Excluir a={a} aoFim={aoFechar} aoVoltar={() => setModo('ver')} />
      ) : (
        <div className="grid gap-4 tab:grid-cols-[1fr_1.1fr]">
          <div>
            {a.tem_foto ? (
              <button className="block w-full" onClick={() => setFotoGrande(true)} aria-label="Ampliar foto">
                <img src={`/api/fotos/${a.id}`} alt={`Odômetro do ${a.numero_ordem}`} className="w-full rounded-[var(--r-sm)] border border-line bg-surface-2 object-contain max-h-80" />
              </button>
            ) : (
              <div className="rounded-[var(--r-sm)] border border-dashed border-line p-6 text-center text-muted">Foto removida pela retenção</div>
            )}
          </div>
          <div className="flex flex-col gap-3">
            <dl className="grid grid-cols-2 gap-3">
              <Info rotulo="Diesel"><span className="num text-xl">{formatLitros(a.diesel_l)} L</span></Info>
              {a.usa_arla && <Info rotulo="ARLA"><span className="num text-xl">{formatLitros(a.arla_l)} L</span></Info>}
              {a.usa_roleta && <Info rotulo="Roleta">{a.roleta !== null ? formatInteiro(a.roleta) : `Não lida: ${a.roleta_nao_lida_motivo ?? ''}`}</Info>}
              {a.usa_roleta && <Info rotulo="Anterior / Δ">{a.roleta_anterior !== null ? formatInteiro(a.roleta_anterior) : '—'} / {a.passageiros !== null ? formatInteiro(a.passageiros) : '—'}{a.movimentos_acumulados && a.movimentos_acumulados > 1 ? ` (${a.movimentos_acumulados} mov.)` : ''}</Info>}
              <Info rotulo="Abastecedor">{a.abastecedor}</Info>
              <Info rotulo="Registrado">{formatDataHoraBR(a.registrado_em)}</Info>
              {a.odometro_km !== null && <Info rotulo="Odômetro">{formatInteiro(a.odometro_km)} km</Info>}
            </dl>
            {!!a.flags.length && <Flags flags={a.flags} />}
            {a.justificativa && <p className="text-sm">Justificativa: <i>{a.justificativa}</i></p>}
            {!!a.historico?.length && (
              <div>
                <h3 className="font-bold text-sm uppercase tracking-wide text-muted mb-1">Histórico</h3>
                <ul className="text-sm flex flex-col gap-1.5">
                  {a.historico.map((h, i) => (
                    <li key={i} className="border-l-2 border-line pl-2">
                      <b>{ROTULO_ACAO[h.acao] ?? h.acao}</b> por {h.usuario ?? '—'} em {formatDataHoraBR(h.em)}
                      {h.acao === 'CORRIGIR' && h.antes && h.depois && (
                        <span className="block text-muted">
                          {Object.keys(h.depois)
                            .filter((k) => h.antes![k] !== h.depois![k] && h.depois![k] !== undefined)
                            .map((k) => `${k.replace('_l', '')} ${h.antes![k] ?? '—'} → ${h.depois![k] ?? '—'}`)
                            .join(' · ')}
                          {h.justificativa ? ` — ${h.justificativa}` : ''}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex gap-2 flex-wrap mt-1">
              {podeCorrigir ? (
                <button className="btn btn-soft flex-1" onClick={() => setModo('corrigir')} data-testid="btn-corrigir"><IcLapis /> Corrigir</button>
              ) : (
                <span className="btn btn-soft flex-1 opacity-60 cursor-default"><IcCadeado /> {a.usuario_id === usuario?.id && a.movimento_status !== 'ABERTO' ? 'Movimento fechado' : 'Correção só pelo admin'}</span>
              )}
              {admin && <button className="btn btn-ghost text-bad" onClick={() => setModo('excluir')}><IcLixo /> Excluir</button>}
            </div>
          </div>
        </div>
      )}
      {fotoGrande && a && (
        <Sheet aberto aoFechar={() => setFotoGrande(false)} largo titulo={`Foto do odômetro · ${a.numero_ordem}`}>
          <img src={`/api/fotos/${a.id}`} alt="Odômetro" className="w-full rounded-[var(--r-sm)]" />
        </Sheet>
      )}
    </Sheet>
  );
}

function Corrigir({ a, aoFim }: { a: Abastecimento; aoFim: () => void }) {
  const { admin } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const [diesel, setDiesel] = useState(String(a.diesel_l).replace('.', ','));
  const [arla, setArla] = useState(a.arla_l !== null ? String(a.arla_l).replace('.', ',') : '');
  const [leitura, setLeitura] = useState<EstadoLeitura>(leituraVazia(a.roleta !== null ? String(a.roleta) : ''));
  const [just, setJust] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const corpo: Record<string, unknown> = { diesel_l: parseDecimalBR(diesel), justificativa: just || null };
      if (a.usa_arla) corpo.arla_l = parseDecimalBR(arla);
      if (a.usa_roleta) Object.assign(corpo, camposLeitura(leitura));
      return api(`/api/abastecimentos/${a.id}`, { method: 'PATCH', json: corpo });
    },
    onSuccess: () => {
      toast(`${a.numero_ordem} corrigido`, 'sucesso');
      qc.invalidateQueries();
      aoFim();
    },
    onError: (e) => setErro(mensagemErro(e)),
  });
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <Campo rotulo={`Diesel (L) — tanque ${formatLitros(a.tanque_diesel_l)} L`} htmlFor="c-diesel">
        <input id="c-diesel" className="input input-grande" inputMode="decimal" value={diesel} onChange={(e) => setDiesel(e.target.value)} data-testid="corrigir-diesel" />
      </Campo>
      {a.usa_arla && (
        <Campo rotulo="ARLA (L)" htmlFor="c-arla">
          <input id="c-arla" className="input input-grande" inputMode="decimal" value={arla} onChange={(e) => setArla(e.target.value)} />
        </Campo>
      )}
      {a.usa_roleta && <CampoRoleta id="c-roleta" l={leitura} set={setLeitura} anterior={a.roleta_anterior} />}
      <Campo rotulo={admin ? 'Justificativa (obrigatória)' : 'Justificativa (opcional)'} htmlFor="c-just">
        <input id="c-just" className="input" value={just} onChange={(e) => setJust(e.target.value)} required={admin} minLength={admin ? 3 : 0} data-testid="corrigir-justificativa" />
      </Campo>
      {erro && <p className="campo-erro">{erro}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" onClick={aoFim}>Cancelar</button>
        <button className="btn btn-primary flex-1" disabled={m.isPending} data-testid="salvar-correcao">Salvar correção</button>
      </div>
    </form>
  );
}

function Excluir({ a, aoFim, aoVoltar }: { a: Abastecimento; aoFim: () => void; aoVoltar: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [just, setJust] = useState('');
  const m = useMutation({
    mutationFn: () => api(`/api/abastecimentos/${a.id}`, { method: 'DELETE', json: { justificativa: just } }),
    onSuccess: () => {
      toast(`Lançamento do ${a.numero_ordem} excluído`, 'info');
      qc.invalidateQueries();
      aoFim();
    },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <p>
        {a.movimento_status === 'ABERTO'
          ? `O ${a.numero_ordem} volta para PENDENTE no movimento.`
          : `O movimento está fechado: o ${a.numero_ordem} passa a NÃO ABASTECIDO com o motivo "Lançamento excluído".`}
      </p>
      <Campo rotulo="Justificativa" htmlFor="e-just">
        <input id="e-just" className="input" value={just} onChange={(e) => setJust(e.target.value)} required minLength={3} />
      </Campo>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" onClick={aoVoltar}>Voltar</button>
        <button className="btn btn-bad flex-1" disabled={just.trim().length < 3 || m.isPending}>Excluir lançamento</button>
      </div>
    </form>
  );
}
