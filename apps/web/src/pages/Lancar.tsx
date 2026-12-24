import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { aplicarRodizio, alertasDoLancamento, chaveFotoSistema, pedeFotoSistema, validarFotosSistema, type CampoSistemaId, camposDoVeiculo, naoFicaPendente, pedeFotoAgora, validarFotosExtras, configDoDia, diaDaSemana, DIAS_SEMANA_NOME, camposParaLancar, exigeCampo, sufixoCampo, formatDataBR, formatInteiro, formatLitros, ordemEfetiva, parseDecimalBR, parseInteiro, pedeCampo, SIS, TIPO_LABEL, validarVolumes } from '@cbh/shared';
import { api, ApiError, SemConexao } from '../lib/api';
import { useApp } from '../lib/contexto';
import { useEstado } from '../lib/dados';
import { comprimirFoto } from '../lib/foto';
import { enviarLancamento, fila } from '../lib/fila';
import { uuid } from '../lib/uuid';
import type { VeiculoPendente } from '../lib/tipos';
import { Campo, CampoRoleta, camposLeitura, Info, leituraValida, leituraVazia, type EstadoLeitura } from '../components/Campos';
import { CamposExtras, FotoExtra, checarExtrasForm, extrasVazios, InfoExtras, type EstadoExtras, type FotosForm } from '../components/CamposExtras';
import { IcAlerta, IcCamera, IcSemRede, IcX } from '../components/Icones';
import { Progresso } from '../components/Progresso';
import { Sheet } from '../components/Sheet';
import { useFila } from '../components/Shell';
import { useToast } from '../components/Toast';

interface Pendentes {
  movimento_id: string | null;
  veiculos: VeiculoPendente[];
}

/** T10 / T22 — Lançar abastecimento. */
export function Lancar() {
  const { config, usuario } = useApp();
  const estado = useEstado();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const filaItens = useFila();
  const [maquinas, setMaquinas] = useState(() => params.get('maquinas') === '1');
  const veiculoParam = params.get('veiculo');
  const origem = params.get('de');

  const [veiculoId, setVeiculoId] = useState<string | null>(veiculoParam);
  const pend = useQuery({
    queryKey: ['pendentes', maquinas, veiculoId],
    queryFn: () => api<Pendentes>(`/api/lancamento/pendentes?maquinas=${maquinas ? 1 : 0}${veiculoId ? `&incluir=${veiculoId}` : ''}`),
    refetchInterval: config.intervalo_atualizacao_s * 1000,
    enabled: !!estado.data?.movimento && estado.data.movimento.status === 'ABERTO',
    placeholderData: (anterior) => anterior,
  });

  // ---- formulário
  const clientUuid = useRef(uuid());
  const [leitura, setLeitura] = useState<EstadoLeitura>(leituraVazia());
  const [foto, setFoto] = useState<Blob | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [processandoFoto, setProcessandoFoto] = useState(false);
  const [arla, setArla] = useState('');
  const [diesel, setDiesel] = useState('');
  const [km, setKm] = useState('');
  const [extras, setExtras] = useState<EstadoExtras>(extrasVazios());
  const [fotosExtras, setFotosExtras] = useState<FotosForm>({});
  /** veículo cujo aviso do dia (ex.: conferir a água no sábado) já recebeu OK */
  const [avisoOk, setAvisoOk] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const enviadoAgora = useRef<string | null>(null);
  const inputFoto = useRef<HTMLInputElement>(null);

  const naFila = useMemo(() => new Set(filaItens.filter((i) => i.status === 'aguardando').map((i) => i.veiculo_id)), [filaItens]);
  const lista = useMemo(() => (pend.data?.veiculos ?? []).filter((v) => !naFila.has(v.veiculo_id)), [pend.data, naFila]);
  const veiculo = lista.find((v) => v.veiculo_id === veiculoId) ?? null;

  useEffect(() => () => { if (fotoUrl) URL.revokeObjectURL(fotoUrl); }, [fotoUrl]);
  // ao abrir o lançamento, busca a configuração atual (campos extras novos aparecem na hora)
  useEffect(() => { void qc.invalidateQueries({ queryKey: ['config-publica'] }); }, [qc]);

  const limpar = (manterVeiculo = false) => {
    clientUuid.current = uuid();
    setLeitura(leituraVazia());
    setFoto(null);
    setFotoUrl(null);
    setArla('');
    setDiesel('');
    setKm('');
    setExtras(extrasVazios());
    setFotosExtras({});
    setErros({});
    setErroGeral(null);
    setConfirmar(false);
    if (!manterVeiculo) {
      setVeiculoId(null);
      if (params.get('veiculo')) setParams({}, { replace: true });
    }
  };

  // ao escolher veículo "que chegou depois", já traz a roleta anotada
  useEffect(() => {
    if (veiculo && veiculo.roleta_movimento !== null && leitura.valor === '' && !leitura.naoLida) {
      setLeitura(leituraVazia(String(veiculo.roleta_movimento)));
    }
  }, [veiculo?.veiculo_id]); // eslint-disable-line react-hooks/exhaustive-deps

  // a atualização automática detectou que o veículo foi lançado por outra pessoa
  useEffect(() => {
    if (!veiculoId || !pend.data || pend.isFetching) return;
    const existe = pend.data.veiculos.some((v) => v.veiculo_id === veiculoId);
    if (!existe && enviadoAgora.current !== veiculoId && !naFila.has(veiculoId)) {
      toast('Este veículo acabou de ser lançado por outra pessoa', 'erro');
      limpar();
    }
  }, [pend.data, pend.isFetching]); // eslint-disable-line react-hooks/exhaustive-deps

  const mov = estado.data?.movimento;
  if (estado.isLoading) return <div className="skeleton h-96" />;
  if (!mov || mov.status !== 'ABERTO') {
    return (
      <div className="card card-pad text-center flex flex-col items-center gap-4 py-10" data-testid="lancar-sem-movimento">
        <p className="text-xl font-bold">Abra o movimento no Painel para começar a noite</p>
        <Link to="/" className="btn btn-primary btn-lg">Ir para o Painel</Link>
      </div>
    );
  }

  // campos extras de alguns dias da semana (ex.: água no sábado): vale o dia do movimento
  const diaMov = diaDaSemana(mov.data_referencia);
  // campos marcados para outros dias da semana ficam desligados hoje
  // rodízio (ex.: água com a frota dividida pela semana): só os campos do dia deste veículo ou atrasados
  const cfgVeic = aplicarRodizio(config, veiculo?.rodizio?.devidos, veiculo?.rodizio?.slots);
  const cfgDia = configDoDia(cfgVeic, diaMov);
  const avisos = veiculo ? alertasDoLancamento(cfgVeic, veiculo, diaMov) : [];
  const mostrarAviso = !!veiculo && avisos.length > 0 && avisoOk !== veiculo.veiculo_id;

  const escolher = (id: string | null) => {
    limpar(true);
    setVeiculoId(id);
    if (!id && params.get('veiculo')) setParams({}, { replace: true });
  };

  const aoFoto = async (f: File | undefined) => {
    if (!f) return;
    setProcessandoFoto(true);
    try {
      const b = await comprimirFoto(f, config.foto_lado_max_px, config.foto_qualidade);
      setFoto(b);
      setFotoUrl(URL.createObjectURL(b));
      setErros((e) => ({ ...e, foto: '' }));
    } catch {
      setErros((e) => ({ ...e, foto: 'Não foi possível ler a foto. Tire outra.' }));
    } finally {
      setProcessandoFoto(false);
      if (inputFoto.current) inputFoto.current.value = '';
    }
  };

  const cs = cfgDia.campos_sistema;
  // o que vale na hora de salvar: "pode concluir depois" aceita ficar em branco (o veículo fica laranja)
  const csL = camposParaLancar(cs);
  const usaDiesel = !!veiculo && pedeCampo(cfgDia, 'diesel', veiculo);
  const volumes = veiculo
    ? validarVolumes({
        diesel: parseDecimalBR(diesel),
        usaDiesel,
        dieselOpcional: !csL.diesel.obrigatorio,
        arla: veiculo.usa_arla ? parseDecimalBR(arla) : null,
        usaArla: veiculo.usa_arla,
        arlaOpcional: !csL.arla.obrigatorio,
        tanqueDiesel: veiculo.tanque_diesel_l,
        tanqueArla: veiculo.tanque_arla_l,
        dieselAltoPct: config.diesel_alto_pct,
      })
    : null;

  // valores digitados nos campos do sistema (para cobrar a foto de contraprova só do que foi preenchido)
  const valoresSis = {
    roleta: veiculo?.usa_roleta && !leitura.naoLida ? parseInteiro(leitura.valor) : null,
    arla_l: veiculo?.usa_arla && arla.trim() ? parseDecimalBR(arla) : null,
    diesel_l: usaDiesel && diesel.trim() ? parseDecimalBR(diesel) : null,
    odometro_km: km ? parseInteiro(km) : null,
  };
  const preenchidoSis: Record<CampoSistemaId, boolean> = {
    roleta: valoresSis.roleta !== null, foto: false, arla: valoresSis.arla_l !== null, diesel: valoresSis.diesel_l !== null, km: valoresSis.odometro_km !== null,
  };
  /** Foto de contraprova de um campo do sistema: aparece quando o valor é preenchido. */
  const fotoSis = (id: CampoSistemaId) => {
    if (!veiculo || !pedeFotoSistema(cfgDia, id, veiculo) || !preenchidoSis[id]) return null;
    const k = chaveFotoSistema(id);
    const erro = erros[`foto_${id}`];
    return (
      <div className="mt-3" data-testid={`foto-sis-${id}`}>
        <FotoExtra
          id={`foto-${k}`}
          campo={k}
          rotulo={`Foto para comprovar: ${cs[id].rotulo}`}
          blob={fotosExtras[k] ?? null}
          atual={null}
          erro={!!erro}
          set={(b) => { setFotosExtras((f) => { const n = { ...f }; if (b) n[k] = b; else delete n[k]; return n; }); setErros((e) => ({ ...e, [`foto_${id}`]: '' })); }}
        />
        {erro && <p className="campo-erro" role="alert">{erro}</p>}
      </div>
    );
  };

  const validar = () => {
    if (!veiculo) return { veiculo: 'Escolha o veículo.' };
    const e: Record<string, string> = { ...(volumes?.erros ?? {}) };
    const roletaEmBranco = !leitura.naoLida && !leitura.valor.trim();
    if (veiculo.usa_roleta && !(roletaEmBranco && !csL.roleta.obrigatorio) && !leituraValida(leitura, veiculo.ultima_roleta, config.roleta_salto_max)) {
      e.roleta = leitura.naoLida ? 'Escolha o motivo de não ter lido.' : 'Anote a roleta (ou confirme a leitura).';
    }
    if (exigeCampo({ campos_sistema: csL }, 'foto', veiculo) && !foto) e.foto = `Tire a ${cs.foto.rotulo.toLowerCase()}.`;
    if (pedeCampo(cfgDia, 'km', veiculo)) {
      if (km && parseInteiro(km) === null) e.km = 'Km inválido.';
      else if (!km && csL.km.obrigatorio) e.km = `Informe ${cs.km.rotulo}.`;
    }
    for (const [k, v] of Object.entries(checarExtrasForm(cfgDia.campos_extras, veiculo.tipo, extras, diaMov).erros)) e[`extra_${k}`] = v;
    for (const [k, v] of Object.entries(validarFotosExtras(cfgDia.campos_extras, veiculo.tipo, extras, (id) => !!fotosExtras[id], diaMov))) e[`extra_${k}`] ||= v;
    Object.assign(e, validarFotosSistema(cfgDia, veiculo, valoresSis, (k) => !!fotosExtras[k]));
    return e;
  };

  const salvar = () => {
    const e = validar();
    setErros(e);
    setErroGeral(null);
    if (Object.values(e).some(Boolean)) {
      document.querySelector('[aria-invalid="true"], .campo-erro')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (config.confirmar_antes_de_salvar) setConfirmar(true);
    else void enviar();
  };

  const enviar = async () => {
    if (!veiculo) return;
    setEnviando(true);
    const campos: Record<string, string> = {
      veiculo_id: veiculo.veiculo_id,
      registrado_em_aparelho: new Date().toISOString(),
    };
    if (usaDiesel && diesel.trim()) campos.diesel_l = diesel;
    if (veiculo.usa_arla) campos.arla_l = arla;
    if (veiculo.usa_roleta) {
      const l = camposLeitura(leitura);
      if (l.roleta !== undefined) campos.roleta = String(l.roleta);
      if (l.roleta_nao_lida_motivo) campos.roleta_nao_lida_motivo = l.roleta_nao_lida_motivo;
      if (l.confirma_leitura) campos.confirma_leitura = 'true';
    }
    if (pedeCampo(cfgDia, 'km', veiculo) && km) campos.odometro_km = km;
    const ex = checarExtrasForm(cfgDia.campos_extras, veiculo.tipo, extras, diaMov).valores;
    // só as fotos dos campos que pedem foto hoje para este veículo
    const idsFoto = new Set(camposDoVeiculo(cfgDia.campos_extras, veiculo.tipo, diaMov).filter((c) => pedeFotoAgora(c, ex[c.id])).map((c) => c.id));
    // e as de contraprova dos campos do sistema que foram preenchidos
    for (const id of ['roleta', 'arla', 'diesel', 'km'] as const) if (pedeFotoSistema(cfgDia, id, veiculo) && preenchidoSis[id]) idsFoto.add(chaveFotoSistema(id));
    const fotosEnviar = Object.fromEntries(Object.entries(fotosExtras).filter(([k]) => idsFoto.has(k)));
    if (Object.keys(ex).length) campos.extras = JSON.stringify(ex);
    const numero = veiculo.numero_ordem;
    const conferirDepois = cfgDia.campos_extras.filter((c) => c.ativo && naoFicaPendente(c) && ex[c.id] === false).map((c) => c.rotulo);
    const id = veiculo.veiculo_id;
    try {
      const r = await enviarLancamento(clientUuid.current, campos, foto, fotosEnviar);
      enviadoAgora.current = id;
      const avisos = (r.avisos as string[] | undefined) ?? [];
      const faltam = ((r.a_concluir as string[] | undefined) ?? []).map((c) => cs[c as keyof typeof cs]?.rotulo ?? c);
      if (faltam.length) toast(`${numero} salvo (laranja) · falta concluir: ${faltam.join(', ')}`, 'info');
      else if (conferirDepois.length) toast(`${numero} salvo · fica no painel para conferir depois: ${conferirDepois.join(', ')}`, 'info');
      else toast(`${numero} concluído${avisos.length ? ` · ${avisos.join(' ')}` : ''}`, 'sucesso');
      limpar();
      await qc.invalidateQueries();
      if (origem === 'painel' || origem === 'dashboard') nav(`/?ok=${id}`);
    } catch (err) {
      if (err instanceof SemConexao) {
        if (config.fila_offline) {
          try {
            await fila.adicionar({ client_uuid: clientUuid.current, usuario_id: usuario?.id, veiculo_id: id, numero_ordem: numero, campos, foto, fotos_extras: fotosEnviar });
            enviadoAgora.current = id;
            toast(`Sem conexão: ${numero} guardado no aparelho e será enviado`, 'info');
            limpar();
            if (origem === 'painel') nav('/');
          } catch {
            setErroGeral('Sem conexão com o servidor. Toque em Confirmar para tentar de novo.');
          }
        } else {
          setErroGeral('Sem conexão com o servidor. Toque em Confirmar para tentar de novo.');
        }
      } else if (err instanceof ApiError) {
        if (err.codigo === 'VEICULO_JA_LANCADO') {
          toast(err.message, 'erro');
          limpar();
          qc.invalidateQueries();
        } else if (err.codigo === 'ROLETA_CONFIRMAR' || err.codigo === 'ROLETA_OBRIGATORIA') {
          setConfirmar(false);
          setErros({ roleta: err.message });
        } else if (err.codigo === 'VALIDACAO') {
          setConfirmar(false);
          setErros(err.campos);
          setErroGeral(err.message);
        } else {
          setConfirmar(false);
          setErroGeral(err.message);
        }
      } else {
        setErroGeral('Erro inesperado. Tente de novo.');
      }
    } finally {
      setEnviando(false);
    }
  };

  const r = estado.data!.quadro!.resumo;

  return (
    <div className="flex flex-col gap-5 max-w-[640px] mx-auto">
      <Progresso r={r} compacto />

      <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); salvar(); }} noValidate>
        {/* 1. Veículo */}
        <section className="flex flex-col gap-2">
          {veiculo ? (
            <div className="card card-pad flex flex-col gap-3" data-testid="veiculo-escolhido">
              <div className="flex items-center gap-3">
                <span className="num text-4xl font-bold">{veiculo.numero_ordem}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold truncate">{veiculo.modelo ?? TIPO_LABEL[veiculo.tipo]}</p>
                  <p className="text-sm text-muted">{TIPO_LABEL[veiculo.tipo]}{veiculo.placa ? ` · ${veiculo.placa}` : ''}{veiculo.situacao === 'NAO_ABASTECIDO' ? ' · marcado NÃO ABASTECIDO (chegou depois)' : ''}</p>
                </div>
                <button type="button" className="btn btn-ghost btn-sm !px-2" onClick={() => escolher(null)} aria-label="Trocar veículo"><IcX /></button>
              </div>
              <dl className="grid grid-cols-3 gap-2 text-sm">
                <Info rotulo="Diesel">{formatLitros(veiculo.tanque_diesel_l)} L</Info>
                {veiculo.usa_arla && <Info rotulo="ARLA">{veiculo.tanque_arla_l ? `${formatLitros(veiculo.tanque_arla_l)} L` : '—'}</Info>}
                {veiculo.usa_roleta && <Info rotulo="Últ. roleta">{veiculo.ultima_roleta !== null ? formatInteiro(veiculo.ultima_roleta) : '—'}</Info>}
              </dl>
              {veiculo.diario_obrigatorio && <span className="pill pill-warn self-start">Abastecimento diário obrigatório</span>}
            </div>
          ) : (
            <EscolherVeiculo lista={lista} carregando={pend.isLoading} aoEscolher={escolher} maquinas={maquinas} setMaquinas={setMaquinas} erro={erros.veiculo} />
          )}
        </section>

        {veiculo && (
          <>
            {/* campos na ordem de Configurações → Lançamento */}
            {ordemEfetiva(config.ordem_campos, cfgDia.campos_extras).map((idCampo) => {
              const limparErroExtras = () => setErros((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('extra_'))));
              if (!idCampo.startsWith(SIS)) {
                const extra = camposDoVeiculo(cfgDia.campos_extras, veiculo.tipo, diaMov).find((c) => c.id === idCampo);
                if (!extra) return null;
                return (
                  <CamposExtras
                    key={idCampo}
                    campos={[extra]}
                    tipoVeiculo={veiculo.tipo}
                    valores={extras}
                    set={(v) => { setExtras(v); limparErroExtras(); }}
                    erros={erros}
                    fotos={fotosExtras}
                    setFoto={(k, b) => { setFotosExtras((f) => { const n = { ...f }; if (b) n[k] = b; else delete n[k]; return n; }); limparErroExtras(); }}
                  />
                );
              }
              switch (idCampo.slice(SIS.length)) {
                case 'roleta':
                  return veiculo.usa_roleta ? (
                    <section key={idCampo}>
                      <CampoRoleta id="roleta" noLancamento l={leitura} set={(l) => { setLeitura(l); setErros((e) => ({ ...e, roleta: '' })); }} anterior={veiculo.ultima_roleta} anteriorData={veiculo.ultima_roleta_data} erro={erros.roleta} autoFocus={!leitura.valor} />
                      {fotoSis('roleta')}
                    </section>
                  ) : null;
                case 'foto':
                  return pedeCampo(cfgDia, 'foto', veiculo) ? (
                    <section key={idCampo}>
                      <span className="campo-label">{cs.foto.rotulo}{sufixoCampo(cs.foto) && <span className="text-muted font-normal">{sufixoCampo(cs.foto)}</span>}</span>
                      <input ref={inputFoto} type="file" accept="image/*" capture="environment" className="sr-only" id="foto" onChange={(e) => aoFoto(e.target.files?.[0])} data-testid="input-foto" />
                      {fotoUrl ? (
                        <div className="flex gap-3 items-center">
                          <img src={fotoUrl} alt={`Prévia: ${cs.foto.rotulo}`} className="w-36 h-28 object-cover rounded-[var(--r-sm)] border border-line" data-testid="previa-foto" />
                          <label htmlFor="foto" className="btn btn-ghost flex-1"><IcCamera /> Refazer</label>
                        </div>
                      ) : (
                        <label htmlFor="foto" className={`btn btn-soft btn-block !min-h-[88px] !text-lg border-2 border-dashed ${erros.foto ? '!border-bad' : '!border-line'}`} aria-invalid={!!erros.foto}>
                          <IcCamera tamanho={30} /> {processandoFoto ? 'Processando…' : 'Tirar foto'}
                        </label>
                      )}
                      {cs.foto.dica && <p className="campo-dica">{cs.foto.dica}</p>}
                      {erros.foto && <p className="campo-erro">{erros.foto}</p>}
                    </section>
                  ) : null;
                case 'arla':
                  return veiculo.usa_arla ? (
                    <section key={idCampo}>
                      <Campo rotulo={cs.arla.rotulo + sufixoCampo(cs.arla)} htmlFor="arla" erro={erros.arla} dica={[cs.arla.dica, veiculo.tanque_arla_l ? `Tanque de ARLA: ${formatLitros(veiculo.tanque_arla_l)} L` : ''].filter(Boolean).join(' · ') || undefined}>
                        <div className="flex flex-col gap-2">
                          <input id="arla" className="input input-grande" inputMode="decimal" autoComplete="off" placeholder={cs.arla.exemplo || undefined} value={arla} onChange={(e) => setArla(e.target.value)} aria-invalid={!!erros.arla} data-testid="campo-arla" />
                          <div className="flex gap-2">
                            {config.atalhos_arla.map((v) => (
                              <button type="button" key={v} className="chip flex-1 justify-center num !text-lg" aria-pressed={parseDecimalBR(arla) === v} onClick={() => setArla(String(v))}>{v}</button>
                            ))}
                          </div>
                        </div>
                      </Campo>
                      {fotoSis('arla')}
                    </section>
                  ) : null;
                case 'diesel':
                  return usaDiesel ? (
                    <section key={idCampo}>
                      <Campo rotulo={cs.diesel.rotulo + sufixoCampo(cs.diesel)} htmlFor="diesel" erro={erros.diesel} dica={[cs.diesel.dica, `Capacidade do tanque: ${formatLitros(veiculo.tanque_diesel_l)} L`].filter(Boolean).join(' · ')}>
                        <input id="diesel" className="input input-grande" inputMode="decimal" autoComplete="off" placeholder={cs.diesel.exemplo || undefined} value={diesel} onChange={(e) => setDiesel(e.target.value)} aria-invalid={!!erros.diesel} data-testid="campo-diesel" />
                      </Campo>
                      {volumes && !volumes.erros.diesel && volumes.avisos.length > 0 && <p className="pill pill-warn mt-2 !rounded-[var(--r-sm)] !py-2"><IcAlerta tamanho={16} /> {volumes.avisos.join(' ')}</p>}
                      {fotoSis('diesel')}
                    </section>
                  ) : null;
                case 'km':
                  return pedeCampo(cfgDia, 'km', veiculo) ? (
                    <section key={idCampo}>
                      <Campo rotulo={cs.km.rotulo + sufixoCampo(cs.km)} htmlFor="km" erro={erros.km} dica={cs.km.dica || undefined}>
                        <input id="km" className="input input-grande" inputMode="numeric" autoComplete="off" placeholder={cs.km.exemplo || undefined} value={km} onChange={(e) => setKm(e.target.value.replace(/\D/g, ''))} aria-invalid={!!erros.km} data-testid="campo-km" />
                      </Campo>
                      {fotoSis('km')}
                    </section>
                  ) : null;
                default:
                  return null;
              }
            })}

            {erroGeral && (
              <div className="card card-pad border-2 border-bad flex gap-3 items-start" role="alert" data-testid="erro-envio">
                <IcSemRede className="text-bad shrink-0" />
                <p className="font-semibold">{erroGeral}</p>
              </div>
            )}

            <div className="rodape-fixo">
              <div className="max-w-[640px] mx-auto">
                <button className="btn btn-primary btn-lg btn-block" disabled={enviando || processandoFoto} data-testid="btn-salvar">Salvar</button>
              </div>
            </div>
          </>
        )}
      </form>

      {confirmar && veiculo && (
        <Sheet aberto aoFechar={() => setConfirmar(false)} titulo={<>Confirmar <span className="num text-3xl">{veiculo.numero_ordem}</span></>} id="confirmar-lancamento">
          <dl className="grid grid-cols-2 gap-3 mb-4">
            {veiculo.usa_roleta && <Info rotulo={cs.roleta.rotulo}>{leitura.naoLida ? `Não lida (${leitura.motivoNaoLida})` : <span className="num text-xl">{formatInteiro(parseInteiro(leitura.valor))}</span>}</Info>}
            {veiculo.usa_arla && <Info rotulo={cs.arla.rotulo}><span className="num text-xl">{formatLitros(parseDecimalBR(arla))}</span></Info>}
            {usaDiesel && <Info rotulo={cs.diesel.rotulo}><span className="num text-xl">{formatLitros(parseDecimalBR(diesel))}</span></Info>}
            {pedeCampo(cfgDia, 'foto', veiculo) && <Info rotulo={cs.foto.rotulo}>{foto ? 'OK' : '—'}</Info>}
            {pedeCampo(cfgDia, 'km', veiculo) && km && <Info rotulo={cs.km.rotulo}><span className="num text-xl">{formatInteiro(parseInteiro(km))}</span></Info>}
            <InfoExtras campos={cfgDia.campos_extras} valores={checarExtrasForm(cfgDia.campos_extras, veiculo.tipo, extras, diaMov).valores} fotos={Object.keys(fotosExtras).filter((k) => !k.startsWith('sis_') || preenchidoSis[k.slice(4) as CampoSistemaId])} />
          </dl>
          {fotoUrl && <img src={fotoUrl} alt="" className="w-full max-h-48 object-contain rounded-[var(--r-sm)] bg-surface-2 mb-4" />}
          {erroGeral && <p className="campo-erro mb-3" role="alert">{erroGeral}</p>}
          <div className="flex gap-2">
            <button className="btn btn-ghost" onClick={() => setConfirmar(false)}>Voltar</button>
            <button className="btn btn-primary btn-lg flex-1" disabled={enviando} onClick={() => void enviar()} data-testid="btn-confirmar">{enviando ? 'Enviando…' : 'Confirmar'}</button>
          </div>
        </Sheet>
      )}
      {mostrarAviso && veiculo && (
        <Sheet aberto aoFechar={() => escolher(null)} titulo={<>Antes de abastecer o <span className="num text-3xl">{veiculo.numero_ordem}</span></>} id="aviso-lancamento">
          <div className="flex flex-col gap-3" data-testid="aviso-do-dia">
            {avisos.map((a) => (
              <div key={a.id} className="rounded-[var(--r-sm)] border-2 border-warn p-4 flex gap-3 items-start">
                <IcAlerta className="text-warn shrink-0 mt-0.5" tamanho={28} />
                <p className="text-lg font-semibold whitespace-pre-line">{a.texto}</p>
              </div>
            ))}
            <p className="text-sm text-muted">Hoje ({DIAS_SEMANA_NOME[diaMov]}) o lançamento pede {avisos.map((a) => `“${a.rotulo}”`).join(', ')}.</p>
          </div>
          <div className="flex gap-2 mt-5">
            <button className="btn btn-ghost" onClick={() => escolher(null)}>Voltar</button>
            <button className="btn btn-primary btn-lg flex-1" onClick={() => setAvisoOk(veiculo.veiculo_id)} data-testid="ok-aviso" autoFocus>OK, continuar</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function EscolherVeiculo({ lista, carregando, aoEscolher, maquinas, setMaquinas, erro }: { lista: VeiculoPendente[]; carregando: boolean; aoEscolher: (id: string) => void; maquinas: boolean; setMaquinas: (b: boolean) => void; erro?: string }) {
  const [busca, setBusca] = useState('');
  const filtrados = useMemo(() => lista.filter((v) => !busca || v.numero_ordem.includes(busca.trim()) || v.numero_ordem.endsWith(busca.trim())).slice(0, 80), [lista, busca]);
  return (
    <div className="flex flex-col gap-2">
      <label className="campo-label" htmlFor="busca-veiculo">{maquinas ? 'Máquina / fora da lista' : 'Veículo'}</label>
      <input
        id="busca-veiculo"
        className="input input-grande"
        inputMode="numeric"
        autoComplete="off"
        placeholder="Digite o nº de ordem"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && filtrados.length === 1) {
            e.preventDefault();
            aoEscolher(filtrados[0].veiculo_id);
          }
        }}
        role="combobox"
        aria-expanded="true"
        aria-controls="lista-veiculos"
        aria-invalid={!!erro}
        data-testid="busca-veiculo"
      />
      {erro && <p className="campo-erro">{erro}</p>}
      <ul id="lista-veiculos" role="listbox" className="card max-h-[46dvh] overflow-y-auto divide-y divide-[var(--border)]" aria-label={maquinas ? 'Máquinas e veículos fora da lista' : 'Veículos pendentes'}>
        {carregando && <li className="p-4"><div className="skeleton h-6" /></li>}
        {!carregando && !filtrados.length && <li className="p-4 text-muted">{lista.length ? 'Nenhum pendente com esse número.' : maquinas ? 'Nenhuma máquina ou veículo fora da lista para lançar.' : 'Nenhum veículo pendente.'}</li>}
        {filtrados.map((v) => (
          <li key={v.veiculo_id} role="option" aria-selected="false">
            <button type="button" className="w-full flex items-center gap-3 px-4 min-h-14 text-left hover:bg-surface-2" onClick={() => aoEscolher(v.veiculo_id)} data-testid="opcao-veiculo">
              <span className="num text-2xl w-24">{v.numero_ordem}</span>
              <span className="text-sm text-muted truncate flex-1">{v.modelo ?? TIPO_LABEL[v.tipo]}</span>
              {v.diario_obrigatorio && <span className="w-2.5 h-2.5 rounded-full bg-bad shrink-0" title="Diário obrigatório" />}
              {v.ultima_roleta_data && <span className="text-xs text-muted hidden tab:inline">últ. {formatDataBR(v.ultima_roleta_data)}</span>}
            </button>
          </li>
        ))}
      </ul>
      <label className="flex items-center gap-2 text-sm font-semibold mt-1 min-h-10">
        <input type="checkbox" className="w-5 h-5 accent-[var(--accent)]" checked={maquinas} onChange={(e) => setMaquinas(e.target.checked)} />
        Só máquinas e veículos fora da lista
      </label>
    </div>
  );
}
