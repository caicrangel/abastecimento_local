import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { aplicarRodizio, chaveFotoSistema, diaDaSemana, formatDataBR, formatDataHoraBR, formatHoraBR, formatInteiro, formatLitros, parseDecimalBR } from '@cbh/shared';
import { api, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import { useEstado } from '../lib/dados';
import type { Abastecimento } from '../lib/tipos';
import { Flags } from './AcoesVeiculo';
import { comprimirFoto } from '../lib/foto';
import { Campo, CampoRoleta, camposLeitura, Info, leituraVazia, type EstadoLeitura } from './Campos';
import { CamposExtras, FotoExtra, checarExtrasForm, extrasParaForm, InfoExtras, type EstadoExtras, type FotosForm } from './CamposExtras';
import { IcCadeado, IcCamera, IcLapis, IcLixo, IcSeta, IcVoltar } from './Icones';
import { Sheet } from './Sheet';
import { useToast } from './Toast';

const ROTULO_ACAO: Record<string, string> = {
  CRIAR: 'Lançado',
  CORRIGIR: 'Corrigido',
  TROCAR_FOTO: 'Foto trocada',
  CONFERIR: 'Conferido depois',
  EXCLUIR: 'Excluído',
};

/** Lista em que o lançamento está (ex.: abastecidos do movimento), para passar de um para o outro com as setas. */
export interface NavegacaoLancamentos {
  ids: string[];
  ir: (id: string) => void;
}

const buscar = (id: string) => api<Abastecimento>(`/api/abastecimentos/${id}`);

export function DetalheAbastecimento({ id, aoFechar, navegacao }: { id: string; aoFechar: () => void; navegacao?: NavegacaoLancamentos }) {
  const { admin, conferente, usuario, config } = useApp();
  const cs = config.campos_sistema;
  const estado = useEstado();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['abastecimento', id], queryFn: () => buscar(id), placeholderData: (anterior) => anterior });
  const [modo, setModo] = useState<'ver' | 'corrigir' | 'excluir'>('ver');
  const [fotoGrande, setFotoGrande] = useState(false);
  const toque = useRef<{ x: number; y: number } | null>(null);
  // dado do lançamento anterior enquanto o novo carrega: mostra só se for o mesmo id
  const a = q.data?.id === id ? q.data : undefined;

  const pos = navegacao ? navegacao.ids.indexOf(id) : -1;
  const anterior = pos > 0 ? navegacao!.ids[pos - 1] : null;
  const proximo = pos >= 0 && pos < navegacao!.ids.length - 1 ? navegacao!.ids[pos + 1] : null;
  useEffect(() => {
    setModo('ver');
    setFotoGrande(false);
  }, [id]);
  // já busca os vizinhos: a troca fica instantânea
  useEffect(() => {
    for (const v of [anterior, proximo]) if (v) void qc.prefetchQuery({ queryKey: ['abastecimento', v], queryFn: () => buscar(v), staleTime: 30_000 });
  }, [anterior, proximo, qc]);
  // setas do teclado (só vendo, fora de campos de texto)
  useEffect(() => {
    if (!navegacao || modo !== 'ver' || fotoGrande) return;
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName)) return;
      if (e.key === 'ArrowLeft' && anterior) { e.preventDefault(); navegacao.ir(anterior); }
      if (e.key === 'ArrowRight' && proximo) { e.preventDefault(); navegacao.ir(proximo); }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [navegacao, modo, fotoGrande, anterior, proximo]);
  const setas = navegacao && pos >= 0 && navegacao.ids.length > 1 && modo === 'ver' ? (
    <span className="inline-flex items-center gap-1 text-sm font-semibold text-muted" data-testid="navegar-lancamentos">
      <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={!anterior} onClick={() => anterior && navegacao.ir(anterior)} aria-label="Lançamento anterior" title="Anterior (←)" data-testid="lancamento-anterior"><IcVoltar tamanho={20} /></button>
      <span className="num whitespace-nowrap" data-testid="posicao-lancamento">{pos + 1} de {navegacao.ids.length}</span>
      <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={!proximo} onClick={() => proximo && navegacao.ir(proximo)} aria-label="Próximo lançamento" title="Próximo (→)" data-testid="lancamento-proximo"><IcSeta tamanho={20} /></button>
    </span>
  ) : null;
  const minutos = a ? (Date.now() - new Date(a.registrado_em).getTime()) / 60_000 : 0;
  // com o movimento aberto (ou reaberto) o abastecedor corrige os seus sem limite de minutos
  const noPlantao = !!a && !!estado.data?.corrige_no_plantao && estado.data.movimento?.id === a.movimento_id;
  const proprioNaJanela = !!a && a.usuario_id === usuario?.id && a.movimento_status === 'ABERTO' && (minutos <= config.janela_correcao_min || noPlantao);
  const podeCorrigir = admin || proprioNaJanela;

  return (
    <Sheet aberto aoFechar={aoFechar} largo id="detalhe-lancamento" titulo={
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {a ? <span><span className="num text-3xl">{a.numero_ordem}</span> <span className="text-muted text-base font-semibold">· {formatDataBR(a.data_referencia)} às {formatHoraBR(a.registrado_em)}</span></span> : 'Lançamento'}
        {setas}
      </span>
    }>
      {!a ? (
        <div className="skeleton h-60" />
      ) : modo === 'corrigir' ? (
        <Corrigir a={a} aoFim={() => setModo('ver')} />
      ) : modo === 'excluir' ? (
        <Excluir a={a} aoFim={aoFechar} aoVoltar={() => setModo('ver')} />
      ) : (
        <div
          className="grid gap-4 tab:grid-cols-[1fr_1.1fr]"
          // no celular: arrastar para o lado troca de lançamento
          onTouchStart={(e) => { toque.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
          onTouchEnd={(e) => {
            const t = toque.current;
            toque.current = null;
            if (!t || !navegacao) return;
            const dx = e.changedTouches[0].clientX - t.x;
            const dy = e.changedTouches[0].clientY - t.y;
            if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
            if (dx > 0 && anterior) navegacao.ir(anterior);
            if (dx < 0 && proximo) navegacao.ir(proximo);
          }}
        >
          <div>
            {a.tem_foto ? (
              <button className="block w-full" onClick={() => setFotoGrande(true)} aria-label="Ampliar foto">
                <img src={`/api/fotos/${a.id}`} alt={`Odômetro do ${a.numero_ordem}`} className="w-full rounded-[var(--r-sm)] border border-line bg-surface-2 object-contain max-h-80" />
              </button>
            ) : (
              <div className="rounded-[var(--r-sm)] border border-dashed border-line p-6 text-center text-muted">Sem foto</div>
            )}
          </div>
          <div className="flex flex-col gap-3">
            <dl className="grid grid-cols-2 gap-3">
              {(a.usa_diesel ?? true) && <Info rotulo={cs.diesel.rotulo}><span className="num text-xl">{formatLitros(a.diesel_l)}</span></Info>}
              {a.usa_arla && <Info rotulo={cs.arla.rotulo}><span className="num text-xl">{formatLitros(a.arla_l)}</span></Info>}
              {a.usa_roleta && <Info rotulo={cs.roleta.rotulo}>{a.roleta !== null ? formatInteiro(a.roleta) : a.roleta_nao_lida_motivo ? `Não lida: ${a.roleta_nao_lida_motivo}` : '—'}</Info>}
              {a.usa_roleta && <Info rotulo="Anterior / Δ">{a.roleta_anterior !== null ? formatInteiro(a.roleta_anterior) : '—'} / {a.passageiros !== null ? formatInteiro(a.passageiros) : '—'}{a.movimentos_acumulados && a.movimentos_acumulados > 1 ? ` (${a.movimentos_acumulados} mov.)` : ''}</Info>}
              <Info rotulo="Abastecedor">{a.abastecedor}</Info>
              <Info rotulo="Registrado">{formatDataHoraBR(a.registrado_em)}</Info>
              {a.odometro_km !== null && <Info rotulo={cs.km.rotulo}>{formatInteiro(a.odometro_km)}</Info>}
              <InfoExtras campos={config.campos_extras} valores={a.extras} fotos={a.fotos_extras} urlFoto={(k) => `/api/fotos/${a.id}?campo=${k}`} />
            </dl>
            {!!a.flags.length && <Flags flags={a.flags} />}
            {a.justificativa && <p className="text-sm">Justificativa: <i>{a.justificativa}</i></p>}
            {!!a.historico?.length && (
              <div>
                <h3 className="font-bold mb-1.5">Histórico</h3>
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
                <span className="btn btn-soft flex-1 opacity-60 cursor-default"><IcCadeado /> {conferente ? 'Somente consulta' : a.usuario_id === usuario?.id && a.movimento_status !== 'ABERTO' ? 'Movimento fechado' : 'Correção só pelo admin'}</span>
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
  const { admin, config } = useApp();
  const [extras, setExtras] = useState<EstadoExtras>(() => extrasParaForm(a.extras));
  const [errosExtras, setErrosExtras] = useState<Record<string, string>>({});
  const [fotosExtras, setFotosExtras] = useState<FotosForm>({});
  const [foto, setFoto] = useState<Blob | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [processando, setProcessando] = useState(false);
  const aoFoto = async (f: File | undefined) => {
    if (!f) return;
    setProcessando(true);
    try {
      const b = await comprimirFoto(f, config.foto_lado_max_px, config.foto_qualidade);
      setFoto(b);
      setFotoUrl(URL.createObjectURL(b));
    } catch {
      setErro('Não foi possível ler a foto. Tire outra.');
    } finally {
      setProcessando(false);
    }
  };
  const toast = useToast();
  const qc = useQueryClient();
  const cs = config.campos_sistema;
  // rodízio: só os campos que o lançamento pede (dia do veículo, atrasado ou já respondidos)
  const camposExtras = aplicarRodizio(config, a.rodizio?.devidos, a.rodizio?.slots).campos_extras;
  const usaDiesel = a.usa_diesel ?? true;
  const [diesel, setDiesel] = useState(a.diesel_l !== null ? String(a.diesel_l).replace('.', ',') : '');
  const [arla, setArla] = useState(a.arla_l !== null ? String(a.arla_l).replace('.', ',') : '');
  const [leitura, setLeitura] = useState<EstadoLeitura>(leituraVazia(a.roleta !== null ? String(a.roleta) : ''));
  const [just, setJust] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: async () => {
      const ex = checarExtrasForm(camposExtras, a.tipo, extras, diaDaSemana(a.data_referencia));
      setErrosExtras(ex.erros);
      if (Object.keys(ex.erros).length) throw new Error(Object.values(ex.erros)[0]);
      const corpo: Record<string, unknown> = { justificativa: just || null, extras: ex.valores };
      if (usaDiesel) corpo.diesel_l = diesel.trim() ? parseDecimalBR(diesel) : null;
      if (a.usa_arla) corpo.arla_l = parseDecimalBR(arla);
      if (a.usa_roleta) Object.assign(corpo, camposLeitura(leitura));
      // as fotos vão primeiro: se alguma falhar, nada dos dados muda
      for (const [k, b] of Object.entries(fotosExtras)) {
        const fd = new FormData();
        if (just) fd.append('justificativa', just);
        fd.append('foto', b, `${k}.jpg`);
        await api(`/api/abastecimentos/${a.id}/foto?campo=${k}`, { method: 'PUT', body: fd });
      }
      if (foto) {
        const fd = new FormData();
        if (just) fd.append('justificativa', just);
        fd.append('foto', foto, 'odometro.jpg');
        await api(`/api/abastecimentos/${a.id}/foto`, { method: 'PUT', body: fd });
      }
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
      {usaDiesel && (
        <Campo rotulo={`${cs.diesel.rotulo} — tanque ${formatLitros(a.tanque_diesel_l)} L`} htmlFor="c-diesel">
          <input id="c-diesel" className="input input-grande" inputMode="decimal" placeholder={cs.diesel.exemplo || undefined} value={diesel} onChange={(e) => setDiesel(e.target.value)} data-testid="corrigir-diesel" />
        </Campo>
      )}
      {a.usa_arla && (
        <Campo rotulo={cs.arla.rotulo} htmlFor="c-arla">
          <input id="c-arla" className="input input-grande" inputMode="decimal" placeholder={cs.arla.exemplo || undefined} value={arla} onChange={(e) => setArla(e.target.value)} />
        </Campo>
      )}
      {a.usa_roleta && <CampoRoleta id="c-roleta" l={leitura} set={setLeitura} anterior={a.roleta_anterior} />}
      {/* fotos de contraprova dos campos do sistema ("Exigir foto") */}
      {(['roleta', 'arla', 'diesel', 'km'] as const)
        .filter((id) => cs[id].exigir_foto || a.fotos_extras?.includes(chaveFotoSistema(id)))
        .filter((id) => (id === 'roleta' ? a.usa_roleta : id === 'arla' ? a.usa_arla : id === 'diesel' ? usaDiesel : true))
        .map((id) => {
          const k = chaveFotoSistema(id);
          return (
            <div key={k}>
              <span className="campo-label">{cs[id].rotulo}</span>
              <FotoExtra id={`c-${k}`} campo={k} rotulo={`Foto para comprovar: ${cs[id].rotulo}`} blob={fotosExtras[k] ?? null}
                atual={a.fotos_extras?.includes(k) ? `/api/fotos/${a.id}?campo=${k}&thumb=1` : null} erro={false}
                set={(b) => setFotosExtras((f) => { const n = { ...f }; if (b) n[k] = b; else delete n[k]; return n; })} />
            </div>
          );
        })}
      <div>
        <span className="campo-label">{cs.foto.rotulo}</span>
        <input type="file" accept="image/*" capture="environment" className="sr-only" id="c-foto" onChange={(e) => { void aoFoto(e.target.files?.[0]); e.target.value = ''; }} data-testid="corrigir-foto" />
        <div className="flex gap-3 items-center">
          {fotoUrl ? (
            <img src={fotoUrl} alt="Nova foto do odômetro" className="w-28 h-20 object-cover rounded-[var(--r-sm)] border-2 border-[var(--accent)]" data-testid="previa-nova-foto" />
          ) : a.tem_foto ? (
            <img src={`/api/fotos/${a.id}?thumb=1`} alt="Foto atual do odômetro" className="w-28 h-20 object-cover rounded-[var(--r-sm)] border border-line" />
          ) : (
            <div className="w-28 h-20 rounded-[var(--r-sm)] border border-dashed border-line grid place-items-center text-xs text-muted">sem foto</div>
          )}
          <label htmlFor="c-foto" className="btn btn-soft flex-1" data-testid="btn-trocar-foto"><IcCamera /> {processando ? 'Processando…' : fotoUrl ? 'Tirar outra' : 'Trocar foto'}</label>
        </div>
        {fotoUrl && <p className="campo-dica">A foto nova substitui a atual ao salvar.</p>}
      </div>
      <CamposExtras
        campos={camposExtras}
        tipoVeiculo={a.tipo}
        diaSemana={diaDaSemana(a.data_referencia)}
        valores={extras}
        set={setExtras}
        erros={errosExtras}
        prefixo="c-extra"
        fotos={fotosExtras}
        setFoto={(k, b) => setFotosExtras((f) => { const n = { ...f }; if (b) n[k] = b; else delete n[k]; return n; })}
        fotoAtual={(k) => (a.fotos_extras?.includes(k) ? `/api/fotos/${a.id}?campo=${k}&thumb=1` : null)}
      />
      <Campo rotulo={admin ? 'Justificativa (obrigatória)' : 'Justificativa (opcional)'} htmlFor="c-just">
        <input id="c-just" className="input" value={just} onChange={(e) => setJust(e.target.value)} required={admin} minLength={admin ? 3 : 0} data-testid="corrigir-justificativa" />
      </Campo>
      {erro && <p className="campo-erro">{erro}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" onClick={aoFim}>Cancelar</button>
        <button className="btn btn-primary flex-1" disabled={m.isPending || processando} data-testid="salvar-correcao">Salvar correção</button>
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
