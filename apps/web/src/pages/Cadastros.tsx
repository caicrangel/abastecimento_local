import { useMemo, useState } from 'react';
import { CabecalhoPagina } from '../components/Pagina';
import { NavLink, Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROTULO_PERFIL, type Perfil, formatDataBR, formatDataHoraBR, formatInteiro, formatLitros, SITUACAO_LABEL, TIPO_LABEL, type Situacao, type TipoVeiculo } from '@cbh/shared';
import { api, ApiError, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import type { Veiculo } from '../lib/tipos';
import { Campo } from '../components/Campos';
import { IcDownload, IcMais, IcUpload } from '../components/Icones';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';

export function Cadastros() {
  return (
    <div className="pagina">
      <CabecalhoPagina titulo="Cadastros" sub="A frota que entra no quadro de cada noite e as pessoas que usam o sistema." />
      <nav className="menu-secoes" aria-label="Cadastros">
        <NavLink to="/cadastros/veiculos" className={({ isActive }) => (isActive ? 'ativo' : '')}>Veículos</NavLink>
        <NavLink to="/cadastros/usuarios" className={({ isActive }) => (isActive ? 'ativo' : '')}>Usuários</NavLink>
      </nav>
      <Routes>
        <Route path="veiculos" element={<Veiculos />} />
        <Route path="usuarios" element={<Usuarios />} />
        <Route path="*" element={<Navigate to="veiculos" replace />} />
      </Routes>
    </div>
  );
}

// ======================================================================= VEÍCULOS (T24)

const FILTROS = [
  ['todos', 'Todos'],
  ['ONIBUS', 'Ônibus'],
  ['APOIO', 'Apoio'],
  ['MAQUINA', 'Máquinas'],
  ['inativos', 'Inativos'],
] as const;

function Veiculos() {
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number][0]>('todos');
  const [editando, setEditando] = useState<Veiculo | 'novo' | null>(null);
  const [importar, setImportar] = useState(false);
  const [params, setParams] = useSearchParams();
  const historico = params.get('historico');
  const q = useQuery({ queryKey: ['veiculos'], queryFn: () => api<Veiculo[]>('/api/veiculos?ativo=todos') });
  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return (q.data ?? []).filter((v) => {
      if (filtro === 'inativos' ? v.ativo : !v.ativo) return false;
      if (filtro !== 'todos' && filtro !== 'inativos' && v.tipo !== filtro) return false;
      return !t || v.numero_ordem.includes(t) || v.placa?.toLowerCase().includes(t) || v.modelo?.toLowerCase().includes(t);
    });
  }, [q.data, busca, filtro]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" className="input !min-h-11 flex-1 min-w-[min(100%,16rem)] max-w-md" placeholder="Buscar nº, placa ou modelo" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar veículo" />
        <div className="flex flex-wrap gap-2 ml-auto">
          <a className="btn btn-ghost" href="/api/veiculos/planilha?frota=1" download title="Baixar a frota em Excel"><IcDownload /> Exportar</a>
          <button className="btn btn-ghost" onClick={() => setImportar(true)} data-testid="importar-planilha"><IcUpload /> Importar planilha</button>
          <button className="btn btn-primary" onClick={() => setEditando('novo')} data-testid="novo-veiculo"><IcMais /> Novo veículo</button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="segmentado max-w-full overflow-x-auto flex-nowrap">
          {FILTROS.map(([k, t]) => (
            <button key={k} type="button" className="shrink-0" aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{t}</button>
          ))}
        </div>
        <span className="text-sm text-muted">{lista.length} veículo(s)</span>
      </div>
      <div className="card overflow-hidden tabela-wrap">
        <table className="tabela tabela-cards">
          <thead>
            <tr><th>Nº</th><th>Tipo</th><th>Modelo</th><th className="hidden desk:table-cell">Placa</th><th className="n">Diesel (L)</th><th className="n">ARLA (L)</th><th className="hidden wide:table-cell">Opções</th><th>Último abast.</th></tr>
          </thead>
          <tbody>
            {q.isLoading && <tr><td colSpan={8}><div className="skeleton h-8" /></td></tr>}
            {lista.map((v) => (
              <tr key={v.id} className="clicavel" onClick={() => setEditando(v)}>
                <td className="num cel-titulo">{v.numero_ordem}{!v.ativo && <span className="pill pill-muted">inativo</span>}</td>
                <td data-rotulo="Tipo">{TIPO_LABEL[v.tipo]}</td>
                <td data-rotulo="Modelo">{v.modelo || '—'}</td>
                <td className="hidden desk:table-cell" data-rotulo="Placa">{v.placa || '—'}</td>
                <td className="n" data-rotulo="Tanque diesel">{formatLitros(v.tanque_diesel_l)}</td>
                <td className="n" data-rotulo="Tanque ARLA">{v.tanque_arla_l ? formatLitros(v.tanque_arla_l) : '—'}</td>
                <td className="hidden wide:table-cell text-sm text-muted">
                  {[v.usa_roleta && 'roleta', v.usa_arla && 'ARLA', v.abastecimento_diario_obrigatorio && 'diário', v.controla_pendencia && 'lista diária'].filter(Boolean).join(', ')}
                </td>
                <td className="whitespace-nowrap" data-rotulo="Último abast.">
                  {v.ultimo_abastecimento ? formatDataBR(v.ultimo_abastecimento.slice(0, 10)) : '—'}
                  {v.situacao_at === 'critico' && <span className="pill pill-bad ml-1">{v.dias_sem_abastecer ?? '?'} d</span>}
                  {v.situacao_at === 'atencao' && <span className="pill pill-warn ml-1">{v.dias_sem_abastecer} d</span>}
                </td>
              </tr>
            ))}
            {!q.isLoading && !lista.length && <tr><td colSpan={8} className="vazio cel-largo"><b>Nenhum veículo.</b>Mude a busca ou o filtro, ou cadastre um novo veículo.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-muted">Veículo com lançamentos não é excluído: só inativado.</p>
      {editando && <FormVeiculo v={editando === 'novo' ? null : editando} aoFechar={() => setEditando(null)} aoHistorico={(id) => { setEditando(null); setParams({ historico: id }); }} />}
      {importar && <ImportarPlanilha aoFechar={() => setImportar(false)} />}
      {historico && <HistoricoVeiculo id={historico} aoFechar={() => setParams({})} />}
    </div>
  );
}

function FormVeiculo({ v, aoFechar, aoHistorico }: { v: Veiculo | null; aoFechar: () => void; aoHistorico: (id: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { config } = useApp() as unknown as { config: { tipos_padrao?: Record<TipoVeiculo, { usa_roleta: boolean; usa_arla: boolean; controla_pendencia: boolean }> } };
  const cfgAdmin = useQuery({ queryKey: ['config-admin'], queryFn: () => api<{ config: { tipos_padrao: Record<TipoVeiculo, { usa_roleta: boolean; usa_arla: boolean; controla_pendencia: boolean }>; diario_obrigatorio_tanque_min: number } }>('/api/configuracoes') });
  void config;
  const [f, setF] = useState({
    numero_ordem: v?.numero_ordem ?? '',
    placa: v?.placa ?? '',
    tipo: (v?.tipo ?? 'ONIBUS') as TipoVeiculo,
    modelo: v?.modelo ?? '',
    tanque_diesel_l: v ? String(v.tanque_diesel_l).replace('.', ',') : '',
    tanque_arla_l: v?.tanque_arla_l ? String(v.tanque_arla_l).replace('.', ',') : '',
    usa_roleta: v?.usa_roleta ?? true,
    usa_arla: v?.usa_arla ?? true,
    abastecimento_diario_obrigatorio: v?.abastecimento_diario_obrigatorio ?? false,
    controla_pendencia: v?.controla_pendencia ?? true,
    ativo: v?.ativo ?? true,
    observacao: v?.observacao ?? '',
  });
  const [erros, setErros] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f, val: unknown) => setF((x) => ({ ...x, [k]: val }));
  const mudarTipo = (t: TipoVeiculo) => {
    const p = cfgAdmin.data?.config.tipos_padrao[t];
    setF((x) => ({ ...x, tipo: t, ...(p && !v ? p : {}) }));
  };
  const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/\./g, '').replace(',', '.')));
  const salvar = useMutation({
    mutationFn: () => {
      const corpo = { ...f, tanque_diesel_l: num(f.tanque_diesel_l), tanque_arla_l: num(f.tanque_arla_l), placa: f.placa || null, modelo: f.modelo || null, observacao: f.observacao || null };
      return v ? api(`/api/veiculos/${v.id}`, { method: 'PATCH', json: corpo }) : api('/api/veiculos', { method: 'POST', json: corpo });
    },
    onSuccess: () => {
      toast(v ? 'Veículo atualizado' : 'Veículo cadastrado', 'sucesso');
      qc.invalidateQueries();
      aoFechar();
    },
    onError: (e) => {
      if (e instanceof ApiError) setErros({ ...e.campos, _: e.message });
      else toast(mensagemErro(e), 'erro');
    },
  });
  const Check = ({ k, rot, dica }: { k: keyof typeof f; rot: string; dica?: string }) => (
    <label className="check !py-2">
      <input type="checkbox" checked={!!f[k]} onChange={(e) => set(k, e.target.checked)} />
      <span><b className="font-semibold">{rot}</b>{dica && <span className="block text-xs text-muted">{dica}</span>}</span>
    </label>
  );
  return (
    <Sheet aberto aoFechar={aoFechar} titulo={v ? `Veículo ${v.numero_ordem}` : 'Novo veículo'} largo id="form-veiculo">
      <form className="grid gap-3 tab:grid-cols-2" onSubmit={(e) => { e.preventDefault(); salvar.mutate(); }}>
        <Campo rotulo="Nº de ordem *" htmlFor="v-num" erro={erros.numero_ordem}><input id="v-num" className="input num !text-xl" value={f.numero_ordem} onChange={(e) => set('numero_ordem', e.target.value)} required /></Campo>
        <Campo rotulo="Tipo *" htmlFor="v-tipo">
          <select id="v-tipo" className="input" value={f.tipo} onChange={(e) => mudarTipo(e.target.value as TipoVeiculo)}>
            <option value="ONIBUS">Ônibus</option><option value="APOIO">Apoio (socorro, van)</option><option value="MAQUINA">Máquina/equipamento</option>
          </select>
        </Campo>
        <Campo rotulo="Placa" htmlFor="v-placa"><input id="v-placa" className="input uppercase" value={f.placa} onChange={(e) => set('placa', e.target.value)} /></Campo>
        <Campo rotulo="Modelo / carroceria · chassi" htmlFor="v-modelo"><input id="v-modelo" className="input" value={f.modelo} onChange={(e) => set('modelo', e.target.value)} /></Campo>
        <Campo rotulo="Tanque diesel (L) *" htmlFor="v-td" erro={erros.tanque_diesel_l}>
          <input id="v-td" className="input" inputMode="decimal" value={f.tanque_diesel_l} onChange={(e) => {
            set('tanque_diesel_l', e.target.value);
            const n = num(e.target.value);
            if (!v && n !== null && cfgAdmin.data) set('abastecimento_diario_obrigatorio', n >= cfgAdmin.data.config.diario_obrigatorio_tanque_min);
          }} required />
        </Campo>
        <Campo rotulo="Tanque ARLA (L)" htmlFor="v-ta"><input id="v-ta" className="input" inputMode="decimal" value={f.tanque_arla_l} onChange={(e) => set('tanque_arla_l', e.target.value)} /></Campo>
        <div className="grid gap-2 tab:col-span-2 tab:grid-cols-2">
          <Check k="usa_roleta" rot="Tem roleta" dica="Pede a leitura da catraca todo movimento" />
          <Check k="usa_arla" rot="Usa ARLA" />
          <Check k="abastecimento_diario_obrigatorio" rot="Abastecimento diário obrigatório" dica="Ficar sem abastecer gera alerta crítico (padrão para ≥ 600 L)" />
          <Check k="controla_pendencia" rot="Entra na lista diária" dica="Aparece no quadro e conta no progresso" />
          <Check k="ativo" rot="Ativo" />
        </div>
        <div className="tab:col-span-2"><Campo rotulo="Observação" htmlFor="v-obs"><textarea id="v-obs" className="input" rows={2} value={f.observacao} onChange={(e) => set('observacao', e.target.value)} /></Campo></div>
        {erros._ && <p className="campo-erro tab:col-span-2">{erros._}</p>}
        <div className="flex gap-2 tab:col-span-2 flex-wrap">
          {v && <button type="button" className="btn btn-ghost" onClick={() => aoHistorico(v.id)}>Histórico</button>}
          <button type="button" className="btn btn-ghost ml-auto" onClick={aoFechar}>Cancelar</button>
          <button className="btn btn-primary" disabled={salvar.isPending} data-testid="salvar-veiculo">Salvar</button>
        </div>
      </form>
    </Sheet>
  );
}

interface ResultadoImport {
  confirmado: boolean;
  resumo: { novas: number; atualizadas: number; sem_mudanca: number; erros: number };
  linhas?: { linha: number; numero_ordem: string; status: string; erros: string[]; mudancas?: string[] }[];
}

/** Importação instantânea: baixa a planilha modelo, preenche e envia — os veículos são cadastrados na hora. */
function ImportarPlanilha({ aoFechar }: { aoFechar: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [nome, setNome] = useState('');
  const [res, setRes] = useState<ResultadoImport | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const enviar = async (f: File | undefined) => {
    if (!f) return;
    setNome(f.name);
    setErro(null);
    setRes(null);
    setEnviando(true);
    try {
      const fd = new FormData();
      fd.append('arquivo', f, f.name);
      const r = await api<ResultadoImport>('/api/veiculos/importar?confirmar=true&parcial=true', { method: 'POST', body: fd });
      setRes(r);
      const feitos = r.resumo.novas + r.resumo.atualizadas;
      if (feitos) {
        toast(`${r.resumo.novas} cadastrado(s), ${r.resumo.atualizadas} atualizado(s)`, 'sucesso');
        qc.invalidateQueries();
      }
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setEnviando(false);
    }
  };
  const comErro = res?.linhas?.filter((l) => l.status === 'erro') ?? [];
  const alterados = res?.linhas?.filter((l) => l.status !== 'erro') ?? [];
  return (
    <Sheet aberto aoFechar={aoFechar} titulo="Importar veículos pela planilha" largo id="importar">
      <div className="flex flex-col gap-4">
        <ol className="grid gap-3 tab:grid-cols-2">
          <li className="card !bg-surface-2 p-3 flex flex-col gap-2">
            <span className="text-sm font-bold"><span className="pill pill-muted mr-1">1</span> Baixe a planilha modelo</span>
            <span className="text-sm text-muted">Excel com as colunas certas, listas de opções e instruções. Colunas amarelas são obrigatórias.</span>
            <div className="flex flex-wrap gap-2 mt-auto">
              <a className="btn btn-primary btn-sm" href="/api/veiculos/planilha" download data-testid="baixar-modelo"><IcDownload tamanho={18} /> Planilha modelo</a>
              <a className="btn btn-ghost btn-sm" href="/api/veiculos/planilha?frota=1" download title="A frota atual no mesmo formato, para editar em massa e reenviar"><IcDownload tamanho={18} /> Frota atual</a>
            </div>
          </li>
          <li className="card !bg-surface-2 p-3 flex flex-col gap-2">
            <span className="text-sm font-bold"><span className="pill pill-muted mr-1">2</span> Envie a planilha preenchida</span>
            <span className="text-sm text-muted">Os veículos são cadastrados na hora. Nº de ordem que já existe é atualizado. Também aceita CSV com <b>;</b>.</span>
          </li>
        </ol>
        <label
          className={`flex flex-col items-center justify-center gap-1 min-h-28 rounded-[var(--r)] border-2 border-dashed cursor-pointer text-center p-4 transition-colors ${arrastando ? 'border-accent bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]' : 'border-line hover:border-accent'}`}
          onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => { e.preventDefault(); setArrastando(false); void enviar(e.dataTransfer.files?.[0]); }}
        >
          <IcUpload tamanho={28} />
          <span className="font-bold">{enviando ? 'Importando…' : nome ? `Enviar outra planilha (última: ${nome})` : 'Escolher ou arrastar a planilha aqui'}</span>
          <span className="text-xs text-muted">.xlsx ou .csv</span>
          <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="sr-only" disabled={enviando}
            onChange={(e) => { void enviar(e.target.files?.[0]); e.target.value = ''; }} data-testid="arquivo-planilha" />
        </label>
        {enviando && <div className="skeleton h-10" />}
        {erro && <p className="campo-erro" role="alert">{erro}</p>}
        {res && (
          <div className="flex flex-col gap-3" data-testid="resultado-importacao">
            <div className="flex flex-wrap gap-2">
              <span className="pill pill-ok">{res.resumo.novas} cadastrado(s)</span>
              <span className="pill pill-warn">{res.resumo.atualizadas} atualizado(s)</span>
              <span className="pill pill-muted">{res.resumo.sem_mudanca} sem mudança</span>
              {res.resumo.erros > 0 && <span className="pill pill-bad">{res.resumo.erros} com erro (não importado)</span>}
            </div>
            {comErro.length > 0 && (
              <div>
                <p className="font-bold text-sm mb-1">Corrija estas linhas na planilha e envie de novo:</p>
                <div className="max-h-[35dvh] overflow-auto border border-line rounded-[var(--r-sm)]">
                  <table className="tabela">
                    <thead><tr><th>Linha</th><th>Nº</th><th>Problema</th></tr></thead>
                    <tbody>
                      {comErro.map((l) => (
                        <tr key={l.linha}><td>{l.linha}</td><td className="num">{l.numero_ordem || '—'}</td><td className="text-sm text-bad">{l.erros.join('; ')}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {alterados.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer font-semibold">Ver o que foi cadastrado/atualizado ({alterados.length})</summary>
                <ul className="mt-1 max-h-48 overflow-auto">
                  {alterados.map((l) => <li key={l.linha}><b className="num">{l.numero_ordem}</b> — {l.status === 'nova' ? 'novo' : l.mudancas?.join('; ')}</li>)}
                </ul>
              </details>
            )}
            <button className="btn btn-primary self-end" onClick={aoFechar}>Concluir</button>
          </div>
        )}
      </div>
    </Sheet>
  );
}

interface Hist {
  veiculo: Veiculo;
  historico: { data_referencia: string; situacao: Situacao; diesel_l: number | null; arla_l: number | null; abastecedor: string | null; roleta: number | null; passageiros: number | null; motivo: string | null; ciencia_por_nome: string | null; flags: string[] }[];
  correcoes: { em: string; antes: Record<string, unknown>; depois: Record<string, unknown>; justificativa: string | null }[];
}
function HistoricoVeiculo({ id, aoFechar }: { id: string; aoFechar: () => void }) {
  const q = useQuery({ queryKey: ['historico', id], queryFn: () => api<Hist>(`/api/veiculos/${id}/historico`) });
  return (
    <Sheet aberto aoFechar={aoFechar} largo titulo={q.data ? <>Histórico · <span className="num text-2xl">{q.data.veiculo.numero_ordem}</span></> : 'Histórico'} id="historico">
      {!q.data ? <div className="skeleton h-40" /> : (
        <div className="overflow-auto max-h-[65dvh]">
          <table className="tabela tabela-cards">
            <thead><tr><th>Data</th><th>Situação</th><th className="n">Diesel</th><th className="n">ARLA</th><th className="n">Roleta</th><th className="n">Pass.</th><th>Quem</th></tr></thead>
            <tbody>
              {q.data.historico.map((h) => (
                <tr key={h.data_referencia}>
                  <td className="num cel-titulo">{formatDataBR(h.data_referencia)}</td>
                  <td className="cel-largo" data-rotulo="Situação"><span className={h.situacao === 'NAO_ABASTECIDO' ? 'text-bad font-bold' : ''}>{SITUACAO_LABEL[h.situacao]}{h.motivo ? ` · ${h.motivo}` : ''}</span></td>
                  <td className="n" data-rotulo="Diesel (L)">{formatLitros(h.diesel_l)}</td>
                  <td className="n" data-rotulo="ARLA (L)">{formatLitros(h.arla_l)}</td>
                  <td className="n" data-rotulo="Roleta">{h.roleta !== null ? formatInteiro(h.roleta) : '—'}</td>
                  <td className="n" data-rotulo="Passageiros">{h.passageiros !== null ? formatInteiro(h.passageiros) : '—'}</td>
                  <td data-rotulo="Quem">{h.abastecedor ?? h.ciencia_por_nome ?? '—'}</td>
                </tr>
              ))}
              {!q.data.historico.length && <tr><td colSpan={7} className="text-muted">Sem histórico.</td></tr>}
            </tbody>
          </table>
          {!!q.data.correcoes.length && (
            <div className="mt-4">
              <h3 className="font-bold mb-1">Correções</h3>
              <ul className="text-sm flex flex-col gap-1">
                {q.data.correcoes.map((c, i) => (
                  <li key={i}>{formatDataHoraBR(c.em)} — {Object.keys(c.depois ?? {}).filter((k) => c.antes?.[k] !== c.depois?.[k]).map((k) => `${k} ${c.antes?.[k] ?? '—'} → ${c.depois?.[k] ?? '—'}`).join(', ')}{c.justificativa ? ` — ${c.justificativa}` : ''}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

// ======================================================================= USUÁRIOS (T25)

interface UsuarioAdmin { id: string; nome: string; login: string; perfil: Perfil; ativo: boolean; trocar_senha: boolean; ultimo_acesso: string | null }

function gerarSenha() {
  const c = 'abcdefghjkmnpqrstuvwxyz23456789';
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => c[x % c.length]).join('');
}

function Usuarios() {
  const qc = useQueryClient();
  const toast = useToast();
  const { usuario } = useApp();
  const q = useQuery({ queryKey: ['usuarios'], queryFn: () => api<UsuarioAdmin[]>('/api/usuarios') });
  const [edit, setEdit] = useState<UsuarioAdmin | 'novo' | null>(null);
  const [senhaGerada, setSenhaGerada] = useState<{ nome: string; senha: string } | null>(null);
  const alternar = useMutation({
    mutationFn: (u: UsuarioAdmin) => api(`/api/usuarios/${u.id}`, { method: 'PATCH', json: { ativo: !u.ativo } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['usuarios'] }),
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });
  const resetar = useMutation({
    mutationFn: (u: UsuarioAdmin) => api<{ senha_provisoria: string }>(`/api/usuarios/${u.id}/resetar-senha`, { method: 'POST' }).then((r) => ({ nome: u.nome, senha: r.senha_provisoria })),
    onSuccess: (r) => { setSenhaGerada(r); qc.invalidateQueries({ queryKey: ['usuarios'] }); },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted">{q.data?.length ?? 0} usuário(s). Inativos não conseguem entrar.</span>
        <button className="btn btn-primary" onClick={() => setEdit('novo')} data-testid="novo-usuario"><IcMais /> Novo usuário</button>
      </div>
      <div className="card overflow-hidden tabela-wrap">
        <table className="tabela tabela-cards">
          <thead><tr><th>Nome</th><th>Login</th><th>Perfil</th><th>Situação</th><th className="hidden tab:table-cell">Último acesso</th><th></th></tr></thead>
          <tbody>
            {q.data?.map((u) => (
              <tr key={u.id}>
                <td className="font-semibold cel-titulo !text-[1.02rem]">{u.nome}</td>
                <td data-rotulo="Login">{u.login}</td>
                <td data-rotulo="Perfil">{ROTULO_PERFIL[u.perfil]}</td>
                <td data-rotulo="Situação"><span className="flex flex-wrap gap-1">{u.ativo ? <span className="pill pill-ok">ativo</span> : <span className="pill pill-muted">inativo</span>}{u.trocar_senha && <span className="pill pill-warn">senha provisória</span>}</span></td>
                <td data-rotulo="Último acesso" className="whitespace-nowrap">{u.ultimo_acesso ? formatDataHoraBR(u.ultimo_acesso) : '—'}</td>
                <td className="text-right whitespace-nowrap cel-acoes">
                  <button className="btn btn-ghost btn-sm mr-1" onClick={() => setEdit(u)}>Editar</button>
                  <button className="btn btn-ghost btn-sm mr-1" onClick={() => confirm(`Gerar nova senha provisória para ${u.nome}? As sessões abertas serão encerradas.`) && resetar.mutate(u)}>Resetar senha</button>
                  {u.id !== usuario?.id && <button className="btn btn-soft btn-sm" onClick={() => alternar.mutate(u)}>{u.ativo ? 'Inativar' : 'Ativar'}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <FormUsuario u={edit === 'novo' ? null : edit} aoFechar={() => setEdit(null)} aoSenha={setSenhaGerada} />}
      <Sheet aberto={!!senhaGerada} aoFechar={() => setSenhaGerada(null)} titulo="Senha provisória">
        <p>Entregue ao(à) <b>{senhaGerada?.nome}</b>. Será pedida a troca no primeiro acesso.</p>
        <p className="num text-4xl text-center my-4 tracking-widest select-all" data-testid="senha-provisoria">{senhaGerada?.senha}</p>
        <button className="btn btn-primary btn-block" onClick={() => setSenhaGerada(null)}>Pronto</button>
      </Sheet>
    </div>
  );
}

function FormUsuario({ u, aoFechar, aoSenha }: { u: UsuarioAdmin | null; aoFechar: () => void; aoSenha: (s: { nome: string; senha: string }) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ nome: u?.nome ?? '', login: u?.login ?? '', perfil: u?.perfil ?? 'ABASTECEDOR', senha: u ? '' : gerarSenha() });
  const [erros, setErros] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => (u ? api(`/api/usuarios/${u.id}`, { method: 'PATCH', json: { nome: f.nome, login: f.login, perfil: f.perfil } }) : api('/api/usuarios', { method: 'POST', json: f })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['usuarios'] });
      if (!u) aoSenha({ nome: f.nome, senha: f.senha });
      else toast('Usuário atualizado', 'sucesso');
      aoFechar();
    },
    onError: (e) => (e instanceof ApiError ? setErros({ ...e.campos, _: e.message }) : toast(mensagemErro(e), 'erro')),
  });
  return (
    <Sheet aberto aoFechar={aoFechar} titulo={u ? `Editar ${u.nome}` : 'Novo usuário'} id="form-usuario">
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <Campo rotulo="Nome" htmlFor="u-nome" erro={erros.nome}><input id="u-nome" className="input" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required /></Campo>
        <Campo rotulo="Login (usuário)" htmlFor="u-login" erro={erros.login} dica="Letras, números, ponto ou hífen. Sem e-mail."><input id="u-login" className="input" autoCapitalize="none" value={f.login} onChange={(e) => setF({ ...f, login: e.target.value.toLowerCase() })} required /></Campo>
        <Campo rotulo="Perfil" htmlFor="u-perfil">
          <select id="u-perfil" className="input" value={f.perfil} onChange={(e) => setF({ ...f, perfil: e.target.value as Perfil })} data-testid="u-perfil">
            <option value="ABASTECEDOR">Abastecedor</option><option value="CONFERENTE">Conferente (só consulta)</option><option value="ADMIN">Administrador</option>
          </select>
        </Campo>
        {!u && (
          <Campo rotulo="Senha provisória" htmlFor="u-senha" erro={erros.senha} dica="O usuário troca no primeiro acesso.">
            <div className="flex gap-2"><input id="u-senha" className="input num !text-xl" value={f.senha} onChange={(e) => setF({ ...f, senha: e.target.value })} minLength={6} required /><button type="button" className="btn btn-ghost" onClick={() => setF({ ...f, senha: gerarSenha() })}>Gerar</button></div>
          </Campo>
        )}
        {erros._ && <p className="campo-erro">{erros._}</p>}
        <button className="btn btn-primary" disabled={m.isPending} data-testid="salvar-usuario">Salvar</button>
      </form>
    </Sheet>
  );
}
