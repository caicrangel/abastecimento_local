import { useMemo, useState } from 'react';
import { CabecalhoPagina, TituloSecao } from '../components/Pagina';
import { useQuery } from '@tanstack/react-query';
import { FLAG_LABEL, formatDataBR, formatDataHoraBR, formatHoraBR, formatInteiro, formatLitros, formatPct, somarDias } from '@cbh/shared';
import { api } from '../lib/api';
import { useEstado } from '../lib/dados';
import { IcDownload, IcImprimir } from '../components/Icones';
import { ImpressaoRelatorio, textoPeriodo } from '../components/ImpressaoRelatorio';

interface Coluna { campo: string; titulo: string; tipo: string }
interface Rel { codigo: string; titulo: string; colunas: Coluna[]; linhas: Record<string, unknown>[]; totais?: Record<string, unknown> }

const RELS: [string, string, string][] = [
  ['R1', 'Resumo por movimento', 'Abastecidos, não abastecidos, diesel, ARLA e passageiros por dia'],
  ['R2', 'Lançamentos detalhados', 'Um lançamento por linha, com roleta, Δ, volumes e link da foto'],
  ['R3', 'Não abastecidos', 'Motivo, observação, ciência e movimentos seguidos'],
  ['R4', 'Por veículo', 'Totais por nº de ordem no período'],
  ['R5', 'Por abastecedor', 'Lançamentos, litros e correções'],
  ['R6', 'Dias sem abastecer (AT)', 'Risco de perder a Autorização de Tráfego'],
  ['R7', 'Inconsistências', 'Roleta menor, salto, diesel alto, não lida, corrigidos'],
  ['R8', 'Roleta / SBE', 'Leituras por veículo e dia, com Δ de passageiros'],
];
const TIPOS: Record<string, string> = { ONIBUS: 'Ônibus', APOIO: 'Apoio', MAQUINA: 'Máquinas' };
const SITUACOES_AT: Record<string, string> = { critico: 'Crítico', atencao: 'Atenção', ok: 'OK' };
const OCORRENCIA_EXTRA: Record<string, string> = { COM: 'Com alerta', SEM: 'Sem alerta' };
const rotuloOcorrencia = (o: string) => OCORRENCIA_EXTRA[o] ?? FLAG_LABEL[o as keyof typeof FLAG_LABEL] ?? o;
const TODAS_OCORRENCIAS = ['ROLETA_MENOR', 'SALTO_ROLETA', 'ROLETA_NAO_LIDA', 'DIESEL_ALTO', 'EDITADO'];

/**
 * Filtros que valem para cada relatório (conferidos com os dados que ele mostra).
 * usuario: rótulo do filtro de pessoa — quem lançou (R2/R5), quem marcou o não abastecido (R3), quem gerou a ocorrência (R7).
 * R8 só traz veículos com roleta, então não oferece "Máquinas".
 */
const FILTROS: Record<string, { tipos: string[]; usuario?: string; ocorrencias?: string[]; rotuloOcorrencia?: string; motivo?: boolean; situacaoAT?: boolean }> = {
  R1: { tipos: ['ONIBUS', 'APOIO', 'MAQUINA'] },
  R2: { tipos: ['ONIBUS', 'APOIO', 'MAQUINA'], usuario: 'Abastecedor', ocorrencias: ['COM', 'SEM', ...TODAS_OCORRENCIAS], rotuloOcorrencia: 'Alertas' },
  R3: { tipos: ['ONIBUS', 'APOIO', 'MAQUINA'], usuario: 'Marcado por', motivo: true },
  R4: { tipos: ['ONIBUS', 'APOIO', 'MAQUINA'] },
  R5: { tipos: ['ONIBUS', 'APOIO', 'MAQUINA'], usuario: 'Abastecedor' },
  R6: { tipos: ['ONIBUS', 'APOIO', 'MAQUINA'], situacaoAT: true },
  R7: { tipos: ['ONIBUS', 'APOIO', 'MAQUINA'], usuario: 'Usuário', ocorrencias: TODAS_OCORRENCIAS, rotuloOcorrencia: 'Tipo de ocorrência' },
  R8: { tipos: ['ONIBUS', 'APOIO'], usuario: undefined, ocorrencias: ['COM', 'SEM', 'ROLETA_MENOR', 'SALTO_ROLETA', 'ROLETA_NAO_LIDA'], rotuloOcorrencia: 'Observações' },
};

const PERIODOS = [
  ['mov', 'Movimento atual'],
  ['7', '7 dias'],
  ['14', '14 dias'],
  ['30', '30 dias'],
  ['custom', 'Personalizado'],
] as const;

function fmt(v: unknown, tipo: string) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string' && !['texto', 'data', 'datahora', 'hora', 'link'].includes(tipo)) return v;
  switch (tipo) {
    case 'decimal': return formatLitros(Number(v));
    case 'inteiro': return formatInteiro(Number(v));
    case 'pct': return formatPct(Number(v) * 100);
    case 'data': return /^\d{4}-/.test(String(v)) ? formatDataBR(String(v), true) : String(v);
    case 'datahora': return formatDataHoraBR(String(v));
    case 'hora': return formatHoraBR(String(v));
    default: return String(v);
  }
}

/** T23 — Relatórios com exportação XLSX e CSV. */
export function Relatorios() {
  const estado = useEstado();
  const [cod, setCod] = useState('R1');
  const [periodo, setPeriodo] = useState<(typeof PERIODOS)[number][0]>('7');
  const hoje = estado.data?.data_referencia_atual ?? new Date().toISOString().slice(0, 10);
  const movAtual = estado.data?.movimento?.data_referencia ?? hoje;
  // personalizado: data e hora (com hora, entram os movimentos iniciados dentro da janela)
  const [de, setDe] = useState(`${somarDias(hoje, -6)}T00:00`);
  const [ate, setAte] = useState(`${hoje}T23:59`);
  const [veiculo, setVeiculo] = useState('');
  const [tipo, setTipo] = useState('');
  const [usuario, setUsuario] = useState('');
  const [ocorrencia, setOcorrencia] = useState('');
  const [motivo, setMotivo] = useState('');
  const [situacaoAT, setSituacaoAT] = useState('');
  const motivos = useQuery({ queryKey: ['motivos-rel'], queryFn: () => api<{ id: string; descricao: string; ativo?: boolean }[]>('/api/motivos?todos=1') });
  // cada relatório mostra só os filtros que se aplicam aos dados que ele exibe
  const F = FILTROS[cod];
  const [layout, setLayout] = useState<'padrao' | 'planilha'>('padrao');
  const usuarios = useQuery({ queryKey: ['usuarios-nomes'], queryFn: () => api<{ id: string; nome: string }[]>('/api/usuarios/nomes') });

  const intervalo = useMemo(() => {
    if (periodo === 'mov') return { de: movAtual, ate: movAtual };
    if (periodo === 'custom') return { de, ate };
    const n = Number(periodo);
    return { de: somarDias(hoje, -(n - 1)), ate: hoje };
  }, [periodo, de, ate, hoje, movAtual]);

  const qs = useMemo(() => {
    const p = new URLSearchParams({ de: intervalo.de, ate: intervalo.ate });
    const F = FILTROS[cod];
    if (veiculo.trim()) p.set('veiculo', veiculo.trim());
    if (tipo && F.tipos.includes(tipo)) p.set('tipo', tipo);
    if (F.usuario && usuario) p.set('usuario', usuario);
    if (F.ocorrencias && ocorrencia && F.ocorrencias.includes(ocorrencia)) p.set('ocorrencia', ocorrencia);
    if (F.motivo && motivo) p.set('motivo', motivo);
    if (F.situacaoAT && situacaoAT) p.set('situacao', situacaoAT);
    if (cod === 'R2') p.set('layout', layout);
    return p.toString();
  }, [intervalo, veiculo, tipo, usuario, ocorrencia, motivo, situacaoAT, layout, cod]);

  const q = useQuery({ queryKey: ['rel', cod, qs], queryFn: () => api<Rel>(`/api/relatorios/${cod}?${qs}`) });
  const r = q.data;
  const usaPeriodo = cod !== 'R6';
  const [, nomeRel, descRel] = RELS.find(([c]) => c === cod)!;
  const filtrosImpressao: [string, string][] = [
    ...(veiculo.trim() ? [['Nº de ordem', veiculo.trim()] as [string, string]] : []),
    ...(F.ocorrencias && ocorrencia && F.ocorrencias.includes(ocorrencia) ? [[F.rotuloOcorrencia ?? 'Ocorrência', rotuloOcorrencia(ocorrencia)] as [string, string]] : []),
    ...(F.motivo && motivo ? [['Motivo', motivos.data?.find((m) => m.id === motivo)?.descricao ?? '—'] as [string, string]] : []),
    ...(F.situacaoAT && situacaoAT ? [['Situação', SITUACOES_AT[situacaoAT] ?? situacaoAT] as [string, string]] : []),
    ...(tipo && F.tipos.includes(tipo) ? [['Tipo de veículo', TIPOS[tipo] ?? tipo] as [string, string]] : []),
    ...(F.usuario && usuario ? [[F.usuario, usuarios.data?.find((u) => u.id === usuario)?.nome ?? '—'] as [string, string]] : []),
    ...(cod === 'R2' && layout === 'planilha' ? [['Colunas', 'layout da planilha'] as [string, string]] : []),
  ];

  return (
    <div className="pagina">
      {r && (
        <ImpressaoRelatorio
          r={r}
          nome={nomeRel}
          descricao={descRel}
          periodo={usaPeriodo ? textoPeriodo(intervalo.de, intervalo.ate) : `posição em ${formatDataBR(hoje, true)}`}
          filtros={filtrosImpressao}
          fmt={fmt}
        />
      )}
      <div className="no-print">
        <CabecalhoPagina
          titulo="Relatórios"
          sub="Escolha o relatório, ajuste o período e os filtros. A prévia abaixo é a mesma que vai para o XLSX, o CSV e a impressão."
          acoes={
            <>
              <button className="btn btn-ghost" disabled={!r} onClick={() => window.print()} data-testid="imprimir"><IcImprimir /> Imprimir / PDF</button>
              <a className="btn btn-ghost" href={`/api/relatorios/${cod}?${qs}&formato=csv`} download data-testid="exportar-csv"><IcDownload /> CSV</a>
              <a className="btn btn-primary" href={`/api/relatorios/${cod}?${qs}&formato=xlsx`} download data-testid="exportar-xlsx"><IcDownload /> Exportar XLSX</a>
            </>
          }
        />
      </div>
      <div className="grid gap-5 desk:grid-cols-[260px_minmax(0,1fr)] items-start">
        <nav className="menu-secoes vertical no-print" role="tablist" aria-label="Relatório">
          {RELS.map(([c, t, d]) => (
            <button key={c} role="tab" aria-selected={cod === c} onClick={() => setCod(c)} data-testid={`rel-${c}`}>
              <span>{t}</span>
              <span className="desc">{d}</span>
            </button>
          ))}
        </nav>
        <div className="flex flex-col gap-4 min-w-0">
          <div className="card card-pad flex flex-col gap-4 no-print">
            {usaPeriodo && (
              <div className="flex flex-col gap-2">
                <span className="text-[0.82rem] font-semibold text-muted">Período</span>
                <div className="segmentado self-start">
                  {PERIODOS.map(([k, t]) => (
                    <button key={k} type="button" aria-pressed={periodo === k} onClick={() => setPeriodo(k)} data-testid={`periodo-${k}`}>{t}</button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid gap-3 grid-cols-2 tab:grid-cols-3 wide:grid-cols-4">
              {usaPeriodo && periodo === 'custom' && (
                <>
                  <label className="filtro col-span-2 tab:col-span-1"><span>De (data e hora)</span><input type="datetime-local" className="input" value={de} max={ate} onChange={(e) => setDe(e.target.value)} data-testid="rel-de" /></label>
                  <label className="filtro col-span-2 tab:col-span-1"><span>Até (data e hora)</span><input type="datetime-local" className="input" value={ate} min={de} onChange={(e) => setAte(e.target.value)} data-testid="rel-ate" /></label>
                </>
              )}
              <label className="filtro"><span>Nº de ordem</span><input className="input" inputMode="numeric" placeholder="Todos" value={veiculo} onChange={(e) => setVeiculo(e.target.value)} /></label>
              <label className="filtro"><span>Tipo de veículo</span>
                <select className="input" value={F.tipos.includes(tipo) ? tipo : ''} onChange={(e) => setTipo(e.target.value)} data-testid="rel-tipo">
                  <option value="">Todos</option>
                  {F.tipos.map((t) => <option key={t} value={t}>{TIPOS[t]}</option>)}
                </select>
              </label>
              {F.ocorrencias && (
                <label className="filtro"><span>{F.rotuloOcorrencia ?? 'Ocorrência'}</span>
                  <select className="input" value={F.ocorrencias.includes(ocorrencia) ? ocorrencia : ''} onChange={(e) => setOcorrencia(e.target.value)} data-testid="rel-ocorrencia">
                    <option value="">Todas</option>
                    {F.ocorrencias.map((o) => <option key={o} value={o}>{rotuloOcorrencia(o)}</option>)}
                  </select>
                </label>
              )}
              {F.motivo && (
                <label className="filtro"><span>Motivo</span>
                  <select className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} data-testid="rel-motivo">
                    <option value="">Todos</option>
                    {motivos.data?.map((m) => <option key={m.id} value={m.id}>{m.descricao}{m.ativo === false ? ' (inativo)' : ''}</option>)}
                  </select>
                </label>
              )}
              {F.situacaoAT && (
                <label className="filtro"><span>Situação</span>
                  <select className="input" value={situacaoAT} onChange={(e) => setSituacaoAT(e.target.value)} data-testid="rel-situacao">
                    <option value="">Todas</option>
                    {Object.entries(SITUACOES_AT).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                  </select>
                </label>
              )}
              {F.usuario && (
                <label className="filtro"><span>{F.usuario}</span>
                  <select className="input" value={usuario} onChange={(e) => setUsuario(e.target.value)} data-testid="rel-usuario">
                    <option value="">Todos</option>
                    {usuarios.data?.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
                  </select>
                </label>
              )}
              {cod === 'R2' && (
                <label className="filtro"><span>Colunas</span>
                  <select className="input" value={layout} onChange={(e) => setLayout(e.target.value as 'padrao' | 'planilha')}>
                    <option value="padrao">Padrão (R2)</option>
                    <option value="planilha">Layout da planilha atual</option>
                  </select>
                </label>
              )}
            </div>
            {usaPeriodo && periodo === 'custom' && (
              <p className="text-xs text-muted">Entram os movimentos <b>iniciados</b> entre as duas datas e horas. Ex.: de 07/12 17:00 até 08/12 05:00 traz o movimento da noite de 07/12.</p>
            )}
          </div>

          <section className="card overflow-hidden">
            <TituloSecao faixa titulo={r?.titulo ?? 'Carregando…'} aside={r ? `${formatInteiro(r.linhas.length)} linha(s)` : undefined} />
            <div className="overflow-auto max-h-[70dvh] print:max-h-none">
              {q.isLoading ? <div className="skeleton h-40 m-3" /> : r && (
                <table className="tabela" data-testid="tabela-relatorio">
                  <thead><tr>{r.colunas.map((c) => <th key={c.campo} className={['decimal', 'inteiro', 'pct'].includes(c.tipo) ? 'n' : ''}>{c.titulo}</th>)}</tr></thead>
                  <tbody>
                    {r.linhas.map((l, i) => (
                      <tr key={i}>
                        {r.colunas.map((c) => (
                          <td key={c.campo} className={['decimal', 'inteiro', 'pct'].includes(c.tipo) ? 'n' : ''}>
                            {c.tipo === 'link' && l[c.campo] ? <a className="underline" href={String(l[c.campo])} target="_blank" rel="noreferrer">foto</a> : c.campo === 'situacao' && String(l[c.campo]).startsWith('NÃO') ? <span className="pill pill-bad">{String(l[c.campo])}</span> : fmt(l[c.campo], c.tipo)}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {!r.linhas.length && <tr><td colSpan={r.colunas.length} className="vazio"><b>Sem dados no período.</b>Mude o período ou limpe os filtros.</td></tr>}
                  </tbody>
                  {r.totais && r.linhas.length > 0 && (
                    <tfoot>
                      <tr>{r.colunas.map((c) => <td key={c.campo} className={['decimal', 'inteiro', 'pct'].includes(c.tipo) ? 'n' : ''}>{c.campo in r.totais! ? (c.tipo === 'data' ? String(r.totais![c.campo]) : fmt(r.totais![c.campo], c.tipo)) : ''}</td>)}</tr>
                    </tfoot>
                  )}
                </table>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
