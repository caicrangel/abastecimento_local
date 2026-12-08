import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  calcularRotulos, formatDataHoraBR, formatInteiro, idCampoExtra, TIPO_CAMPO_EXTRA_LABEL, TIPO_LABEL, TIPOS_CAMPO_EXTRA,
  type Aparencia, type CampoExtra, type Config, type TipoCampoExtra, type TipoVeiculo,
} from '@cbh/shared';
import { api, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import { preferencias, type FonteAparelho, type TemaAparelho } from '../lib/tema';
import type { ItemQuadro } from '../lib/tipos';
import { CabecalhoPagina } from '../components/Pagina';
import { Quadro } from '../components/Quadro';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { IcDescer, IcLixo, IcMais, IcSubir } from '../components/Icones';

interface RespConfig { config: Config; padrao: Config; colunas_r2: { campo: string; titulo: string }[]; personalizadas: string[] }
type Sec = { rota: string; titulo: string; chaves: (keyof Config)[]; desc?: string };

/** Seções da aba — cada uma lista as chaves de configuração que edita (usado para "restaurar padrão"). */
const SECOES: Sec[] = [
  { rota: 'aparencia', titulo: 'Aparência e layout', chaves: ['aparencia'], desc: 'Nome, cores, tema e painel' },
  { rota: 'movimento', titulo: 'Movimento', chaves: ['abastecedor_reabre_no_plantao', 'abastecedor_corrige_no_plantao'], desc: 'Reabrir e corrigir no plantão' },
  { rota: 'lancamento', titulo: 'Lançamento', chaves: ['atalhos_arla', 'pedir_km', 'exigir_foto', 'confirmar_antes_de_salvar', 'fila_offline', 'intervalo_atualizacao_s', 'motivos_roleta_nao_lida', 'campos_extras'], desc: 'Foto, atalhos e campos extras' },
  { rota: 'limites', titulo: 'Limites e alertas', chaves: ['janela_correcao_min', 'roleta_salto_max', 'diesel_alto_pct', 'at_dias_atencao', 'at_dias_critico', 'movimentos_sem_abastecer_alerta', 'diario_obrigatorio_tanque_min'], desc: 'Janelas, saltos e alertas de AT' },
  { rota: 'motivos', titulo: 'Motivos de não abastecimento', chaves: [], desc: 'Lista usada ao marcar não abastecido' },
  { rota: 'tipos', titulo: 'Tipos de veículo', chaves: ['tipos_padrao'], desc: 'Padrões por ônibus, apoio e máquina' },
  { rota: 'relatorios', titulo: 'Relatórios', chaves: ['r2_layout_planilha'], desc: 'Colunas da planilha R2' },
  { rota: 'fotos', titulo: 'Fotos', chaves: ['retencao_fotos_dias', 'foto_lado_max_px', 'foto_qualidade'], desc: 'Retenção, tamanho e qualidade' },
  { rota: 'aparelho', titulo: 'Este aparelho', chaves: [], desc: 'Tema e fonte só neste aparelho' },
  { rota: 'sistema', titulo: 'Sistema e auditoria', chaves: [], desc: 'Versão, backup e auditoria' },
];

export function Configuracoes() {
  const q = useQuery({ queryKey: ['config-admin'], queryFn: () => api<RespConfig>('/api/configuracoes') });
  return (
    <div className="pagina">
      <CabecalhoPagina titulo="Configurações" sub="Regras do sistema valem para todos. As de “Este aparelho” só mudam o aparelho em uso." />
      <div className="grid gap-5 desk:grid-cols-[250px_minmax(0,1fr)] items-start">
        <nav className="menu-secoes vertical" aria-label="Seções de configuração">
          {SECOES.map((s) => (
            <NavLink key={s.rota} to={`/configuracoes/${s.rota}`} className={({ isActive }) => (isActive ? 'ativo' : '')}>
              <span>{s.titulo}</span>
              {s.desc && <span className="desc">{s.desc}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="min-w-0">
          {!q.data ? (q.isError ? <p className="campo-erro">{mensagemErro(q.error)}</p> : <div className="skeleton h-64" />) : (
            <Routes>
              <Route path="aparencia" element={<Editor dados={q.data} sec={SECOES[0]} render={(c, set) => <SecAparencia c={c} set={set} />} />} />
              <Route path="movimento" element={<Editor dados={q.data} sec={SECOES[1]} render={(c, set) => <SecMovimento c={c} set={set} />} />} />
              <Route path="lancamento" element={<Editor dados={q.data} sec={SECOES[2]} render={(c, set) => <SecLancamento c={c} set={set} />} />} />
              <Route path="limites" element={<Editor dados={q.data} sec={SECOES[3]} render={(c, set) => <SecLimites c={c} set={set} />} />} />
              <Route path="motivos" element={<SecMotivos />} />
              <Route path="tipos" element={<Editor dados={q.data} sec={SECOES[5]} render={(c, set) => <SecTipos c={c} set={set} />} />} />
              <Route path="relatorios" element={<Editor dados={q.data} sec={SECOES[6]} render={(c, set) => <SecRelatorios c={c} set={set} colunas={q.data!.colunas_r2} />} />} />
              <Route path="fotos" element={<Editor dados={q.data} sec={SECOES[7]} render={(c, set) => <SecFotos c={c} set={set} />} />} />
              <Route path="aparelho" element={<SecAparelho />} />
              <Route path="sistema" element={<SecSistema />} />
              <Route path="*" element={<Navigate to="aparencia" replace />} />
            </Routes>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- editor genérico com barra de salvar

type Setter = <K extends keyof Config>(k: K, v: Config[K]) => void;

function Editor({ dados, sec, render }: { dados: RespConfig; sec: Sec; render: (c: Config, set: Setter) => ReactNode }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { setPrevia } = useApp();
  const [c, setC] = useState<Config>(dados.config);
  useEffect(() => setC(dados.config), [dados.config]);
  const alterado = useMemo(() => sec.chaves.some((k) => JSON.stringify(c[k]) !== JSON.stringify(dados.config[k])), [c, dados.config, sec.chaves]);
  const personalizada = sec.chaves.some((k) => dados.personalizadas.includes(k));
  const set: Setter = (k, v) => setC((x) => ({ ...x, [k]: v }));

  // prévia ao vivo: a aparência sendo editada já vale para a tela inteira (só neste aparelho, até salvar)
  useEffect(() => {
    if (sec.chaves.includes('aparencia')) setPrevia(alterado ? c.aparencia : null);
  }, [c.aparencia, alterado, sec.chaves, setPrevia]);
  useEffect(() => () => setPrevia(null), [setPrevia]);

  const depois = (r: { config: Config }, msg: string) => {
    qc.setQueryData<RespConfig>(['config-admin'], (d) => (d ? { ...d, config: r.config } : d));
    qc.invalidateQueries();
    toast(msg, 'sucesso');
  };
  const salvar = useMutation({
    mutationFn: () => api<{ config: Config }>('/api/configuracoes', { method: 'PUT', json: Object.fromEntries(sec.chaves.map((k) => [k, c[k]])) }),
    onSuccess: (r) => depois(r, 'Configurações salvas'),
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });
  const restaurar = useMutation({
    mutationFn: () => api<{ config: Config }>('/api/configuracoes/restaurar', { method: 'POST', json: { chaves: sec.chaves } }),
    onSuccess: (r) => { setC(r.config); depois(r, 'Padrão restaurado'); },
    onError: (e) => toast(mensagemErro(e), 'erro'),
  });

  return (
    <div className="flex flex-col gap-4 pb-28">
      <div className="flex items-center gap-2 flex-wrap">
        <h2 className="font-display font-bold text-2xl mr-auto">{sec.titulo}</h2>
        {personalizada && <span className="pill pill-muted">personalizado</span>}
      </div>
      {render(c, set)}
      <div className="rodape-fixo flex gap-2 items-center" data-testid="barra-salvar">
        <button className="btn btn-ghost btn-sm" disabled={restaurar.isPending} onClick={() => confirm(`Restaurar o padrão de "${sec.titulo}"?`) && restaurar.mutate()}>Restaurar padrão</button>
        <span className="text-sm text-muted ml-auto hidden tab:inline">{alterado ? 'Alterações não salvas' : 'Tudo salvo'}</span>
        <button className="btn btn-ghost" disabled={!alterado} onClick={() => setC(dados.config)}>Descartar</button>
        <button className="btn btn-primary" disabled={!alterado || salvar.isPending} onClick={() => salvar.mutate()} data-testid="salvar-config">Salvar</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- blocos de formulário

function Grupo({ titulo, dica, children }: { titulo: string; dica?: ReactNode; children: ReactNode }) {
  return (
    <section className="card card-pad flex flex-col gap-4">
      <div>
        <h3 className="font-bold text-[1.05rem] leading-tight">{titulo}</h3>
        {dica && <p className="text-sm text-muted mt-0.5">{dica}</p>}
      </div>
      {children}
    </section>
  );
}

function Linha({ rotulo, dica, children }: { rotulo: string; dica?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col tab:flex-row tab:items-center gap-1.5 tab:gap-4">
      <div className="tab:w-64 shrink-0">
        <div className="font-semibold">{rotulo}</div>
        {dica && <div className="text-xs text-muted">{dica}</div>}
      </div>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

function Opcoes<T extends string | number>({ valor, opcoes, aoMudar, nome }: { valor: T; opcoes: [T, string][]; aoMudar: (v: T) => void; nome?: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={nome}>
      {opcoes.map(([v, r]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={valor === v} className="chip" aria-pressed={valor === v} onClick={() => aoMudar(v)}>{r}</button>
      ))}
    </div>
  );
}

function Liga({ rotulo, dica, valor, aoMudar, testid }: { rotulo: string; dica?: string; valor: boolean; aoMudar: (v: boolean) => void; testid?: string }) {
  return (
    <label className="check">
      <input type="checkbox" checked={valor} onChange={(e) => aoMudar(e.target.checked)} data-testid={testid} />
      <span><b className="font-semibold">{rotulo}</b>{dica && <span className="block text-sm text-muted">{dica}</span>}</span>
    </label>
  );
}

function Numero({ valor, aoMudar, min, max, passo = 1, sufixo, id }: { valor: number; aoMudar: (v: number) => void; min: number; max: number; passo?: number; sufixo?: string; id?: string }) {
  const [txt, setTxt] = useState(String(valor).replace('.', ','));
  useEffect(() => setTxt(String(valor).replace('.', ',')), [valor]);
  const n = Number(txt.replace(',', '.'));
  const invalido = txt.trim() === '' || Number.isNaN(n) || n < min || n > max;
  return (
    <div>
      <div className="flex items-center gap-2">
        <input id={id} className={`input !w-36 ${invalido ? '!border-bad' : ''}`} inputMode="decimal" value={txt}
          onChange={(e) => {
            setTxt(e.target.value);
            const v = Number(e.target.value.replace(',', '.'));
            if (e.target.value.trim() !== '' && !Number.isNaN(v) && v >= min && v <= max) aoMudar(passo < 1 ? v : Math.round(v));
          }} />
        {sufixo && <span className="text-muted">{sufixo}</span>}
      </div>
      {invalido && <p className="campo-erro">Entre {formatInteiro(min)} e {formatInteiro(max)}</p>}
    </div>
  );
}

function Cor({ valor, aoMudar, sugestoes }: { valor: string; aoMudar: (v: string) => void; sugestoes: string[] }) {
  const [txt, setTxt] = useState(valor);
  useEffect(() => setTxt(valor), [valor]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input type="color" className="w-12 h-12 rounded-[var(--r-sm)] border border-line bg-transparent cursor-pointer" value={valor} onChange={(e) => aoMudar(e.target.value.toUpperCase())} aria-label="Escolher cor" />
      <input className="input !w-32 font-mono uppercase" value={txt} maxLength={7} onChange={(e) => { setTxt(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) aoMudar(e.target.value.toUpperCase()); }} />
      {sugestoes.map((s) => (
        <button key={s} type="button" className="w-9 h-9 rounded-full border-2" style={{ background: s, borderColor: s.toUpperCase() === valor.toUpperCase() ? 'var(--fg)' : 'transparent' }} onClick={() => aoMudar(s)} aria-label={`Cor ${s}`} />
      ))}
    </div>
  );
}

/** Lista editável de textos ou números (com reordenação). */
function ListaEditavel<T extends string | number>({ itens, aoMudar, tipo, max, placeholder, testid }: { itens: T[]; aoMudar: (v: T[]) => void; tipo: 'texto' | 'numero'; max: number; placeholder: string; testid?: string }) {
  const [novo, setNovo] = useState('');
  const mover = (i: number, d: -1 | 1) => {
    const a = [...itens];
    [a[i], a[i + d]] = [a[i + d], a[i]];
    aoMudar(a);
  };
  const adicionar = () => {
    const t = novo.trim();
    if (!t) return;
    const v = (tipo === 'numero' ? Number(t.replace(',', '.')) : t) as T;
    if (tipo === 'numero' && (Number.isNaN(v) || (v as number) < 0)) return;
    if (itens.includes(v)) return setNovo('');
    aoMudar(tipo === 'numero' ? ([...itens, v] as number[]).sort((a, b) => a - b) as T[] : [...itens, v]);
    setNovo('');
  };
  return (
    <div className="flex flex-col gap-2" data-testid={testid}>
      {itens.map((it, i) => (
        <div key={`${it}-${i}`} className="flex items-center gap-1 border border-line rounded-[var(--r-sm)] pl-3 pr-1 py-1">
          <span className="flex-1">{tipo === 'numero' ? `${String(it).replace('.', ',')} L` : it}</span>
          {tipo === 'texto' && <>
            <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Subir"><IcSubir tamanho={18} /></button>
            <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={i === itens.length - 1} onClick={() => mover(i, 1)} aria-label="Descer"><IcDescer tamanho={18} /></button>
          </>}
          <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={itens.length <= 1 && tipo === 'texto'} onClick={() => aoMudar(itens.filter((_, j) => j !== i))} aria-label="Remover"><IcLixo tamanho={18} /></button>
        </div>
      ))}
      {itens.length < max && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); adicionar(); }}>
          <input className="input flex-1" inputMode={tipo === 'numero' ? 'decimal' : 'text'} placeholder={placeholder} value={novo} onChange={(e) => setNovo(e.target.value)} />
          <button className="btn btn-soft" disabled={!novo.trim()}><IcMais /> Incluir</button>
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- APARÊNCIA E LAYOUT

const BLOCOS: [Aparencia['painel_admin_blocos'][number], string][] = [
  ['quadro', 'Quadro da frota'],
  ['progresso', 'Progresso do movimento'],
  ['indicadores', 'Indicadores (litros, passageiros)'],
  ['alertas', 'Alertas'],
  ['por_hora', 'Abastecimentos por hora'],
  ['por_abastecedor', 'Por abastecedor'],
  ['ultimos', 'Últimos lançamentos'],
];

function quadroExemplo(a: Aparencia): ItemQuadro[] {
  const nums = ['30101', '30102', '30103', '30104', '30105', '30106', '30107', '30108', '30109', '30110', '30111', '30112', '31112', '30114', '30115', '30116', '30117', '30118', '80001', '90010'];
  const vs = nums.map((n, i) => ({ id: n, numero_ordem: n, tipo: n.startsWith('8') ? 'APOIO' : n.startsWith('9') ? 'MAQUINA' : 'ONIBUS' }));
  const visiveis = a.mostrar_maquinas_no_quadro ? vs : vs.filter((v) => v.tipo !== 'MAQUINA');
  const rot = calcularRotulos(visiveis, a.quadro_rotulo, a.quadro_digitos_rotulo);
  return visiveis.map((v, i) => ({
    veiculo_id: v.id,
    numero_ordem: v.numero_ordem,
    rotulo: rot.get(v.id)!.rotulo,
    rotulo_completo: rot.get(v.id)!.completo,
    tipo: v.tipo as TipoVeiculo,
    situacao: i % 7 === 3 ? 'NAO_ABASTECIDO' : i < 11 ? 'ABASTECIDO' : 'PENDENTE',
    na_lista: v.tipo !== 'MAQUINA',
    diario_obrigatorio: i % 6 === 0,
  }));
}

function SecAparencia({ c, set }: { c: Config; set: Setter }) {
  const a = c.aparencia;
  const s = <K extends keyof Aparencia>(k: K, v: Aparencia[K]) => set('aparencia', { ...a, [k]: v });
  const blocos = a.painel_admin_blocos;
  const moverBloco = (i: number, d: -1 | 1) => {
    const b = [...blocos];
    [b[i], b[i + d]] = [b[i + d], b[i]];
    s('painel_admin_blocos', b);
  };
  const ocultos = BLOCOS.filter(([k]) => !blocos.includes(k));
  const nome = (k: string) => BLOCOS.find(([b]) => b === k)?.[1] ?? k;
  return (
    <>
      <p className="text-sm text-muted -mt-2">As mudanças aparecem na hora, só para você, como prévia. Ao salvar, valem para todos os aparelhos.</p>
      <Grupo titulo="Identidade">
        <Linha rotulo="Nome do app" dica="Aparece no topo, na tela de entrada e na aba do navegador"><input className="input" value={a.nome_app} maxLength={40} onChange={(e) => s('nome_app', e.target.value)} data-testid="cfg-nome-app" /></Linha>
        <Linha rotulo="Empresa" dica="Cabeçalho dos relatórios impressos"><input className="input" value={a.empresa} maxLength={60} onChange={(e) => s('empresa', e.target.value)} /></Linha>
      </Grupo>
      <Grupo titulo="Tema e cores">
        <Linha rotulo="Tema" dica="Cada aparelho pode escolher o seu em ‘Este aparelho’"><Opcoes nome="Tema" valor={a.tema} aoMudar={(v) => s('tema', v)} opcoes={[['auto', 'Automático'], ['claro', 'Claro'], ['escuro', 'Escuro']]} /></Linha>
        <Linha rotulo="Cor de destaque" dica="Botões principais e seleção"><Cor valor={a.cor_destaque} aoMudar={(v) => s('cor_destaque', v)} sugestoes={['#F5B400', '#FF7A00', '#2F80ED', '#7B61FF', '#0FA3A3']} /></Linha>
        <Linha rotulo="Cor ‘abastecido’"><Cor valor={a.cor_abastecido} aoMudar={(v) => s('cor_abastecido', v)} sugestoes={['#1FA855', '#2E7D32', '#00A3A3']} /></Linha>
        <Linha rotulo="Cor ‘não abastecido’"><Cor valor={a.cor_nao_abastecido} aoMudar={(v) => s('cor_nao_abastecido', v)} sugestoes={['#E5383B', '#C62828', '#D9480F']} /></Linha>
      </Grupo>
      <Grupo titulo="Texto e espaçamento">
        <Linha rotulo="Tamanho da letra"><Opcoes nome="Tamanho da letra" valor={a.escala_fonte} aoMudar={(v) => s('escala_fonte', v)} opcoes={[['normal', 'Normal'], ['grande', 'Grande'], ['muito_grande', 'Muito grande']]} /></Linha>
        <Linha rotulo="Densidade" dica="Compacta mostra mais linhas por tela"><Opcoes nome="Densidade" valor={a.densidade} aoMudar={(v) => s('densidade', v)} opcoes={[['confortavel', 'Confortável'], ['compacta', 'Compacta']]} /></Linha>
        <Linha rotulo="Cantos"><Opcoes nome="Cantos" valor={a.cantos} aoMudar={(v) => s('cantos', v)} opcoes={[['retos', 'Retos'], ['suaves', 'Suaves'], ['arredondados', 'Arredondados']]} /></Linha>
      </Grupo>
      <Grupo titulo="Quadro da frota" dica="Como os números aparecem no quadro verde/vermelho">
        <div className="card !bg-surface-2 p-3 max-w-[480px] overflow-x-auto"><Quadro itens={quadroExemplo(a)} /></div>
        <Linha rotulo="Colunas no celular"><Numero valor={a.quadro_colunas_celular} min={6} max={12} aoMudar={(v) => s('quadro_colunas_celular', v)} sufixo="colunas" /></Linha>
        <Linha rotulo="Tamanho da célula" dica="Tablet e computador"><Opcoes nome="Tamanho da célula" valor={a.quadro_tamanho_celula} aoMudar={(v) => s('quadro_tamanho_celula', v)} opcoes={[['pequena', 'Pequena'], ['normal', 'Normal'], ['grande', 'Grande']]} /></Linha>
        <Linha rotulo="Rótulo da célula"><Opcoes nome="Rótulo" valor={a.quadro_rotulo} aoMudar={(v) => s('quadro_rotulo', v)} opcoes={[['sufixo', 'Últimos dígitos'], ['completo', 'Número completo']]} /></Linha>
        {a.quadro_rotulo === 'sufixo' && <Linha rotulo="Dígitos do rótulo" dica="Se dois veículos colidirem, usa mais dígitos"><Numero valor={a.quadro_digitos_rotulo} min={2} max={6} aoMudar={(v) => s('quadro_digitos_rotulo', v)} sufixo="dígitos" /></Linha>}
        <Liga rotulo="Ponto vermelho no diário obrigatório" valor={a.quadro_mostrar_ponto_diario} aoMudar={(v) => s('quadro_mostrar_ponto_diario', v)} />
        <Liga rotulo="Mostrar máquinas no quadro" dica="Máquinas não contam no progresso; aparecem em cinza" valor={a.mostrar_maquinas_no_quadro} aoMudar={(v) => s('mostrar_maquinas_no_quadro', v)} />
      </Grupo>
      <Grupo titulo="Painel do administrador" dica="Escolha e ordene os blocos. No computador: progresso e indicadores ficam no topo; quadro, gráfico por hora e últimos na coluna principal; alertas e por abastecedor na lateral. A ordem vale dentro de cada área.">
        <div className="flex flex-col gap-2" data-testid="blocos-painel">
          {blocos.map((b, i) => (
            <div key={b} className="flex items-center gap-1 border border-line rounded-[var(--r-sm)] pl-3 pr-1 py-1">
              <span className="text-muted w-6 num">{i + 1}</span>
              <span className="flex-1 font-semibold">{nome(b)}</span>
              <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={i === 0} onClick={() => moverBloco(i, -1)} aria-label="Subir"><IcSubir tamanho={18} /></button>
              <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={i === blocos.length - 1} onClick={() => moverBloco(i, 1)} aria-label="Descer"><IcDescer tamanho={18} /></button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={blocos.length <= 1} onClick={() => s('painel_admin_blocos', blocos.filter((x) => x !== b))}>Ocultar</button>
            </div>
          ))}
          {ocultos.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              <span className="text-sm text-muted self-center">Ocultos:</span>
              {ocultos.map(([k, r]) => <button key={k} type="button" className="chip" onClick={() => s('painel_admin_blocos', [...blocos, k])}><IcMais tamanho={16} /> {r}</button>)}
            </div>
          )}
        </div>
      </Grupo>
      <Grupo titulo="Comportamento da interface">
        <Liga rotulo="Animações" dica="Pulso no quadro, transições de folhas" valor={a.animacoes} aoMudar={(v) => s('animacoes', v)} />
        <Liga rotulo="Vibrar ao salvar/errar" dica="Em celulares que suportam" valor={a.vibracao} aoMudar={(v) => s('vibracao', v)} />
        <Linha rotulo="Tempo dos avisos" dica="Mensagens de ‘salvo’ no rodapé"><Numero valor={a.toast_segundos} min={2} max={10} aoMudar={(v) => s('toast_segundos', v)} sufixo="segundos" /></Linha>
      </Grupo>
    </>
  );
}

// ---------------------------------------------------------------- MOVIMENTO

function SecMovimento({ c, set }: { c: Config; set: Setter }) {
  return (
    <>
      <Grupo titulo="Como funciona o movimento" dica="Não depende de horário.">
        <ul className="text-sm flex flex-col gap-1.5 list-disc pl-5" data-testid="regras-movimento">
          <li>O operador que chega <b>abre o movimento do dia</b>: os veículos da lista entram cinza (pendentes).</li>
          <li>O movimento pertence ao <b>dia em que foi aberto</b>. Aberto dia 07 às 17:00 e fechado dia 08 às 05:00 é o movimento de 07.</li>
          <li>Ele continua aberto depois da meia-noite e na troca de operador (12x36): quem chega continua no mesmo.</li>
          <li>Só fecha quando <b>todos</b> estiverem abastecidos ou marcados como não abastecidos <b>com a roleta anotada</b>. Ninguém fecha por horário.</li>
          <li>Enquanto um movimento estiver aberto, não dá para abrir outro. Se ficar aberto mais de 24 h, o painel do admin avisa.</li>
        </ul>
      </Grupo>
      <Grupo titulo="Permissões do abastecedor">
        <Liga rotulo="Abastecedor pode reabrir o último movimento" dica="Para atualizar ou corrigir algo depois de fechar. Vale enquanto o próximo movimento não for aberto; depois, só o administrador reabre. O motivo fica na auditoria." valor={c.abastecedor_reabre_no_plantao} aoMudar={(v) => set('abastecedor_reabre_no_plantao', v)} testid="cfg-reabre-plantao" />
        <Liga rotulo="Abastecedor corrige os próprios lançamentos enquanto o movimento estiver aberto" dica={`Edita diesel, ARLA, roleta, odômetro, foto e campos extras, e desfaz marcações de não abastecido que ele mesmo fez, sem o limite de ${c.janela_correcao_min} min. Com o movimento fechado, só reabrindo ou pelo administrador. Cada correção fica no histórico.`} valor={c.abastecedor_corrige_no_plantao} aoMudar={(v) => set('abastecedor_corrige_no_plantao', v)} testid="cfg-corrige-plantao" />
      </Grupo>
    </>
  );
}

// ---------------------------------------------------------------- LANÇAMENTO

function SecLancamento({ c, set }: { c: Config; set: Setter }) {
  return (
    <>
      <Grupo titulo="Tela de lançamento">
        <Liga rotulo="Exigir foto da bomba" dica="Sem foto, o abastecedor não consegue salvar" valor={c.exigir_foto} aoMudar={(v) => set('exigir_foto', v)} testid="cfg-exigir-foto" />
        <Liga rotulo="Pedir odômetro (km)" valor={c.pedir_km} aoMudar={(v) => set('pedir_km', v)} />
        <Liga rotulo="Confirmar antes de salvar" dica="Mostra um resumo grande para conferência" valor={c.confirmar_antes_de_salvar} aoMudar={(v) => set('confirmar_antes_de_salvar', v)} />
        <Liga rotulo="Fila sem internet" dica="Guarda no aparelho e envia quando a rede voltar" valor={c.fila_offline} aoMudar={(v) => set('fila_offline', v)} />
        <Linha rotulo="Atualizar o quadro a cada"><Numero valor={c.intervalo_atualizacao_s} min={3} max={120} aoMudar={(v) => set('intervalo_atualizacao_s', v)} sufixo="segundos" /></Linha>
      </Grupo>
      <Grupo titulo="Atalhos de ARLA" dica="Botões de litros rápidos no campo ARLA (até 8)">
        <ListaEditavel tipo="numero" itens={c.atalhos_arla} max={8} placeholder="Litros (ex.: 15)" aoMudar={(v) => set('atalhos_arla', v)} testid="atalhos-arla" />
      </Grupo>
      <Grupo titulo="Motivos de roleta não lida" dica="Opções quando o abastecedor não consegue ler a catraca">
        <ListaEditavel tipo="texto" itens={c.motivos_roleta_nao_lida} max={20} placeholder="Novo motivo" aoMudar={(v) => set('motivos_roleta_nao_lida', v)} testid="motivos-roleta" />
      </Grupo>
      <Grupo
        titulo="Campos extras do lançamento"
        dica="Além de roleta, foto, ARLA e diesel, peça o que precisar (ex.: nível do óleo, pneu calibrado, lacre da bomba). Ao salvar, o campo aparece no celular do abastecedor em poucos segundos, depois do diesel. Os valores entram no detalhe do lançamento e no relatório R2."
      >
        <EditorCamposExtras campos={c.campos_extras} aoMudar={(v) => set('campos_extras', v)} />
      </Grupo>
    </>
  );
}

const NOVO_CAMPO = (id: string): CampoExtra => ({ id, rotulo: '', tipo: 'texto', obrigatorio: false, ativo: true, tipos_veiculo: [], unidade: '', dica: '', opcoes: [], min: null, max: null });

function EditorCamposExtras({ campos, aoMudar }: { campos: CampoExtra[]; aoMudar: (v: CampoExtra[]) => void }) {
  const [novo, setNovo] = useState('');
  const mudar = (i: number, p: Partial<CampoExtra>) => aoMudar(campos.map((c, j) => (j === i ? { ...c, ...p } : c)));
  const mover = (i: number, d: -1 | 1) => {
    const a = [...campos];
    [a[i], a[i + d]] = [a[i + d], a[i]];
    aoMudar(a);
  };
  const adicionar = () => {
    const r = novo.trim();
    if (!r) return;
    aoMudar([...campos, { ...NOVO_CAMPO(idCampoExtra(r, campos.map((c) => c.id))), rotulo: r }]);
    setNovo('');
  };
  const numero = (t: string) => (t.trim() === '' ? null : Number(t.replace(',', '.')));
  return (
    <div className="flex flex-col gap-3" data-testid="campos-extras">
      {!campos.length && <p className="text-sm text-muted">Nenhum campo extra. O lançamento pede só o padrão.</p>}
      {campos.map((c, i) => (
        <fieldset key={c.id} className={`border border-line rounded-[var(--r-sm)] p-3 flex flex-col gap-3 ${c.ativo ? '' : 'opacity-70'}`} data-testid={`cfg-extra-${c.id}`}>
          <div className="flex items-center gap-1">
            <input className="input flex-1 font-semibold" value={c.rotulo} maxLength={60} placeholder="Nome do campo" onChange={(e) => mudar(i, { rotulo: e.target.value })} aria-label="Nome do campo" />
            <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Subir"><IcSubir tamanho={18} /></button>
            <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={i === campos.length - 1} onClick={() => mover(i, 1)} aria-label="Descer"><IcDescer tamanho={18} /></button>
            <button
              type="button"
              className="btn btn-ghost btn-sm !px-2 text-bad"
              onClick={() => { if (confirm(`Remover "${c.rotulo}"? Os valores já lançados continuam gravados, mas deixam de aparecer com este nome. Para só parar de pedir, desligue "Ativo".`)) aoMudar(campos.filter((_, j) => j !== i)); }}
              aria-label={`Remover ${c.rotulo}`}
            ><IcLixo tamanho={18} /></button>
          </div>
          <div className="grid gap-3 tab:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-semibold">Tipo de resposta
              <select className="input" value={c.tipo} onChange={(e) => mudar(i, { tipo: e.target.value as TipoCampoExtra })} data-testid="cfg-extra-tipo">
                {TIPOS_CAMPO_EXTRA.map((t) => <option key={t} value={t}>{TIPO_CAMPO_EXTRA_LABEL[t]}</option>)}
              </select>
            </label>
            {(c.tipo === 'inteiro' || c.tipo === 'decimal') && (
              <label className="flex flex-col gap-1 text-sm font-semibold">Unidade <span className="font-normal text-muted text-xs">(ex.: L, km, %)</span>
                <input className="input" value={c.unidade} maxLength={12} onChange={(e) => mudar(i, { unidade: e.target.value })} />
              </label>
            )}
          </div>
          {(c.tipo === 'inteiro' || c.tipo === 'decimal') && (
            <div className="flex gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold flex-1">Mínimo
                <input className="input" inputMode="decimal" defaultValue={c.min ?? ''} placeholder="sem limite" onBlur={(e) => mudar(i, { min: numero(e.target.value) })} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold flex-1">Máximo
                <input className="input" inputMode="decimal" defaultValue={c.max ?? ''} placeholder="sem limite" onBlur={(e) => mudar(i, { max: numero(e.target.value) })} />
              </label>
            </div>
          )}
          {c.tipo === 'opcoes' && (
            <div>
              <p className="text-sm font-semibold mb-1">Opções <span className="font-normal text-muted">(mínimo 2)</span></p>
              <ListaEditavel tipo="texto" itens={c.opcoes} max={20} placeholder="Nova opção" aoMudar={(v) => mudar(i, { opcoes: v })} testid="cfg-extra-opcoes" />
              {c.opcoes.length < 2 && <p className="campo-erro">Inclua pelo menos 2 opções.</p>}
            </div>
          )}
          <label className="flex flex-col gap-1 text-sm font-semibold">Dica para o abastecedor <span className="font-normal text-muted text-xs">(opcional, aparece embaixo do campo)</span>
            <input className="input" value={c.dica} maxLength={120} onChange={(e) => mudar(i, { dica: e.target.value })} />
          </label>
          <div>
            <p className="text-sm font-semibold mb-1">Pedir para</p>
            <div className="flex flex-wrap gap-2">
              {(['ONIBUS', 'APOIO', 'MAQUINA'] as const).map((t) => {
                const marcado = !c.tipos_veiculo.length || c.tipos_veiculo.includes(t);
                return (
                  <button type="button" key={t} className="chip" aria-pressed={marcado}
                    onClick={() => {
                      const atual = c.tipos_veiculo.length ? c.tipos_veiculo : ['ONIBUS', 'APOIO', 'MAQUINA'] as const;
                      const prox = marcado ? atual.filter((x) => x !== t) : [...atual, t];
                      if (!prox.length) return;
                      mudar(i, { tipos_veiculo: prox.length === 3 ? [] : [...prox] });
                    }}
                  >{TIPO_LABEL[t]}</button>
                );
              })}
            </div>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <Liga rotulo="Obrigatório" valor={c.obrigatorio} aoMudar={(v) => mudar(i, { obrigatorio: v })} testid="cfg-extra-obrigatorio" />
            <Liga rotulo="Ativo" dica="Desligado, deixa de ser pedido" valor={c.ativo} aoMudar={(v) => mudar(i, { ativo: v })} testid="cfg-extra-ativo" />
          </div>
          {!c.rotulo.trim() && <p className="campo-erro">Dê um nome ao campo.</p>}
        </fieldset>
      ))}
      {campos.length < 20 && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); adicionar(); }}>
          <input className="input flex-1" placeholder="Nome do novo campo (ex.: Nível do óleo)" value={novo} maxLength={60} onChange={(e) => setNovo(e.target.value)} data-testid="novo-campo-extra" />
          <button className="btn btn-soft" disabled={!novo.trim()} data-testid="incluir-campo-extra"><IcMais /> Incluir campo</button>
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- LIMITES

function SecLimites({ c, set }: { c: Config; set: Setter }) {
  return (
    <>
      <Grupo titulo="Correções e conferência">
        <Linha rotulo="Janela de correção do abastecedor" dica="Depois disso, só o admin corrige (0 = nunca) — salvo se 'corrige enquanto o movimento estiver aberto' estiver ligado em Movimento"><Numero valor={c.janela_correcao_min} min={0} max={240} aoMudar={(v) => set('janela_correcao_min', v)} sufixo="minutos" /></Linha>
        <Linha rotulo="Salto máximo da roleta" dica="Acima disso, pede confirmação da leitura"><Numero valor={c.roleta_salto_max} min={1} max={1000000} aoMudar={(v) => set('roleta_salto_max', v)} sufixo="passageiros" /></Linha>
        <Linha rotulo="Diesel alto" dica="Avisa quando o volume passa deste % do tanque"><Numero valor={c.diesel_alto_pct} min={50} max={100} aoMudar={(v) => set('diesel_alto_pct', v)} sufixo="% do tanque" /></Linha>
      </Grupo>
      <Grupo titulo="Alertas de frota">
        <Linha rotulo="AT — atenção após"><Numero valor={c.at_dias_atencao} min={1} max={365} aoMudar={(v) => set('at_dias_atencao', v)} sufixo="dias sem abastecer" /></Linha>
        <Linha rotulo="AT — crítico após"><Numero valor={c.at_dias_critico} min={1} max={365} aoMudar={(v) => set('at_dias_critico', v)} sufixo="dias sem abastecer" /></Linha>
        {c.at_dias_atencao > c.at_dias_critico && <p className="campo-erro">Atenção deve ser menor ou igual ao crítico.</p>}
        <Linha rotulo="Alertar após" dica="Movimentos seguidos sem abastecer"><Numero valor={c.movimentos_sem_abastecer_alerta} min={1} max={30} aoMudar={(v) => set('movimentos_sem_abastecer_alerta', v)} sufixo="movimentos" /></Linha>
        <Linha rotulo="Diário obrigatório a partir de" dica="Sugestão ao cadastrar veículo"><Numero valor={c.diario_obrigatorio_tanque_min} min={0} max={5000} aoMudar={(v) => set('diario_obrigatorio_tanque_min', v)} sufixo="L de tanque" /></Linha>
      </Grupo>
    </>
  );
}

// ---------------------------------------------------------------- MOTIVOS DE NÃO ABASTECIMENTO (CRUD)

interface Motivo { id: string; descricao: string; ativo: boolean; ordem: number; usos: number }

function SecMotivos() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['motivos-todos'], queryFn: () => api<Motivo[]>('/api/motivos?todos=1') });
  const [novo, setNovo] = useState('');
  const [editando, setEditando] = useState<Motivo | null>(null);
  const ok = () => { qc.invalidateQueries({ queryKey: ['motivos-todos'] }); qc.invalidateQueries({ queryKey: ['config-publica'] }); };
  const err = (e: unknown) => toast(mensagemErro(e), 'erro');
  const criar = useMutation({ mutationFn: () => api('/api/motivos', { method: 'POST', json: { descricao: novo.trim() } }), onSuccess: () => { setNovo(''); ok(); toast('Motivo incluído', 'sucesso'); }, onError: err });
  const patch = useMutation({ mutationFn: ({ id, ...d }: Partial<Motivo> & { id: string }) => api(`/api/motivos/${id}`, { method: 'PATCH', json: d }), onSuccess: ok, onError: err });
  const excluir = useMutation({ mutationFn: (id: string) => api(`/api/motivos/${id}`, { method: 'DELETE' }), onSuccess: ok, onError: err });
  const lista = q.data ?? [];
  const mover = async (i: number, d: -1 | 1) => {
    const a = lista[i], b = lista[i + d];
    await Promise.all([
      api(`/api/motivos/${a.id}`, { method: 'PATCH', json: { ordem: b.ordem === a.ordem ? a.ordem + d : b.ordem } }),
      api(`/api/motivos/${b.id}`, { method: 'PATCH', json: { ordem: a.ordem } }),
    ]).catch(err);
    ok();
  };
  return (
    <div className="flex flex-col gap-4">
      <h2 className="font-display font-bold text-2xl">Motivos de não abastecimento</h2>
      <p className="text-sm text-muted -mt-2">Aparecem quando um veículo é marcado como ‘não abasteceu’. Motivo já usado não pode ser excluído, só desativado. Salva na hora.</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (novo.trim()) criar.mutate(); }}>
        <input className="input flex-1" placeholder="Novo motivo (ex.: Em vistoria)" value={novo} maxLength={80} onChange={(e) => setNovo(e.target.value)} data-testid="novo-motivo" />
        <button className="btn btn-primary" disabled={!novo.trim() || criar.isPending} data-testid="incluir-motivo"><IcMais /> Incluir</button>
      </form>
      <div className="card divide-y divide-line" data-testid="lista-motivos">
        {q.isLoading && <div className="skeleton h-24 m-3" />}
        {lista.map((m, i) => (
          <div key={m.id} className={`flex items-center gap-1 px-3 py-2 ${m.ativo ? '' : 'opacity-60'}`}>
            <div className="flex-1 min-w-0">
              <div className="font-semibold">{m.descricao}</div>
              <div className="text-xs text-muted">{m.usos ? `usado ${formatInteiro(m.usos)}×` : 'nunca usado'}{!m.ativo && ' · desativado'}</div>
            </div>
            <button className="btn btn-ghost btn-sm !px-2" disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Subir"><IcSubir tamanho={18} /></button>
            <button className="btn btn-ghost btn-sm !px-2" disabled={i === lista.length - 1} onClick={() => mover(i, 1)} aria-label="Descer"><IcDescer tamanho={18} /></button>
            <button className="btn btn-ghost btn-sm" onClick={() => setEditando(m)}>Renomear</button>
            <button className="btn btn-soft btn-sm" onClick={() => patch.mutate({ id: m.id, ativo: !m.ativo })}>{m.ativo ? 'Desativar' : 'Ativar'}</button>
            {!m.usos && <button className="btn btn-ghost btn-sm !px-2" onClick={() => confirm(`Excluir "${m.descricao}"?`) && excluir.mutate(m.id)} aria-label="Excluir"><IcLixo tamanho={18} /></button>}
          </div>
        ))}
      </div>
      <Sheet aberto={!!editando} aoFechar={() => setEditando(null)} titulo="Renomear motivo">
        {editando && <RenomearMotivo m={editando} aoSalvar={(d) => { patch.mutate({ id: editando.id, descricao: d }); setEditando(null); }} />}
      </Sheet>
    </div>
  );
}

function RenomearMotivo({ m, aoSalvar }: { m: Motivo; aoSalvar: (d: string) => void }) {
  const [d, setD] = useState(m.descricao);
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (d.trim()) aoSalvar(d.trim()); }}>
      <input className="input" value={d} maxLength={80} onChange={(e) => setD(e.target.value)} autoFocus />
      {m.usos > 0 && <p className="text-sm text-muted">O novo nome aparece também nas marcações antigas.</p>}
      <button className="btn btn-primary" disabled={!d.trim()}>Salvar</button>
    </form>
  );
}

// ---------------------------------------------------------------- TIPOS DE VEÍCULO

function SecTipos({ c, set }: { c: Config; set: Setter }) {
  const tipos: TipoVeiculo[] = ['ONIBUS', 'APOIO', 'MAQUINA'];
  const s = (t: TipoVeiculo, k: 'usa_roleta' | 'usa_arla' | 'controla_pendencia', v: boolean) => set('tipos_padrao', { ...c.tipos_padrao, [t]: { ...c.tipos_padrao[t], [k]: v } });
  return (
    <>
      <p className="text-sm text-muted -mt-2">Valores já marcados ao cadastrar um veículo novo de cada tipo (podem ser mudados no cadastro). Não altera veículos existentes.</p>
      <div className="grid gap-3 wide:grid-cols-3">
        {tipos.map((t) => (
          <Grupo key={t} titulo={TIPO_LABEL[t]}>
            <Liga rotulo="Tem roleta" valor={c.tipos_padrao[t].usa_roleta} aoMudar={(v) => s(t, 'usa_roleta', v)} />
            <Liga rotulo="Usa ARLA" valor={c.tipos_padrao[t].usa_arla} aoMudar={(v) => s(t, 'usa_arla', v)} />
            <Liga rotulo="Entra na lista diária" dica="Aparece no quadro e conta no progresso" valor={c.tipos_padrao[t].controla_pendencia} aoMudar={(v) => s(t, 'controla_pendencia', v)} />
          </Grupo>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- RELATÓRIOS (layout da planilha R2)

function SecRelatorios({ c, set, colunas }: { c: Config; set: Setter; colunas: { campo: string; titulo: string }[] }) {
  const cols = c.r2_layout_planilha;
  const fora = colunas.filter((x) => !cols.some((k) => k.campo === x.campo));
  const atual = (v: typeof cols) => set('r2_layout_planilha', v);
  const mover = (i: number, d: -1 | 1) => { const a = [...cols]; [a[i], a[i + d]] = [a[i + d], a[i]]; atual(a); };
  const padrao = (campo: string) => colunas.find((x) => x.campo === campo)?.titulo ?? campo;
  return (
    <Grupo titulo="R2 — layout ‘planilha’" dica="Colunas, nomes e ordem da exportação R2 no formato da planilha antiga (Excel/CSV, opção ‘Layout: planilha’).">
      <div className="flex flex-col gap-2" data-testid="colunas-r2">
        {cols.map((k, i) => (
          <div key={k.campo} className="flex items-center gap-1 border border-line rounded-[var(--r-sm)] pl-3 pr-1 py-1">
            <span className="text-muted w-6 num">{String.fromCharCode(65 + i)}</span>
            <input className="input !min-h-10 flex-1" value={k.titulo} maxLength={80} onChange={(e) => atual(cols.map((x, j) => (j === i ? { ...x, titulo: e.target.value } : x)))} aria-label={`Título da coluna ${padrao(k.campo)}`} />
            <span className="text-xs text-muted hidden tab:inline w-36 truncate" title={padrao(k.campo)}>{padrao(k.campo)}</span>
            <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Subir"><IcSubir tamanho={18} /></button>
            <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={i === cols.length - 1} onClick={() => mover(i, 1)} aria-label="Descer"><IcDescer tamanho={18} /></button>
            <button type="button" className="btn btn-ghost btn-sm !px-2" disabled={cols.length <= 1} onClick={() => atual(cols.filter((_, j) => j !== i))} aria-label="Remover"><IcLixo tamanho={18} /></button>
          </div>
        ))}
      </div>
      {cols.some((k) => !k.titulo.trim()) && <p className="campo-erro">Toda coluna precisa de um título.</p>}
      {fora.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <span className="text-sm text-muted self-center">Incluir coluna:</span>
          {fora.map((x) => <button key={x.campo} type="button" className="chip" onClick={() => atual([...cols, x])}><IcMais tamanho={16} /> {x.titulo}</button>)}
        </div>
      )}
    </Grupo>
  );
}

// ---------------------------------------------------------------- FOTOS

function SecFotos({ c, set }: { c: Config; set: Setter }) {
  return (
    <>
      <Grupo titulo="Retenção" dica="Fotos mais antigas são apagadas toda madrugada. Os lançamentos continuam; só a imagem sai.">
        <Linha rotulo="Guardar fotos por"><Numero valor={c.retencao_fotos_dias} min={7} max={3650} aoMudar={(v) => set('retencao_fotos_dias', v)} sufixo="dias" /></Linha>
      </Grupo>
      <Grupo titulo="Compressão no celular" dica="Fotos menores enviam mais rápido no Wi-Fi da garagem">
        <Linha rotulo="Maior lado"><Numero valor={c.foto_lado_max_px} min={640} max={4000} aoMudar={(v) => set('foto_lado_max_px', v)} sufixo="pixels" /></Linha>
        <Linha rotulo="Qualidade JPEG">
          <div className="flex items-center gap-3">
            <input type="range" min={0.3} max={0.95} step={0.05} value={c.foto_qualidade} onChange={(e) => set('foto_qualidade', Number(e.target.value))} className="flex-1 max-w-72 accent-[var(--accent)]" />
            <span className="num w-12">{Math.round(c.foto_qualidade * 100)}%</span>
          </div>
        </Linha>
      </Grupo>
    </>
  );
}

// ---------------------------------------------------------------- ESTE APARELHO (preferências locais)

function SecAparelho() {
  const [tema, setTema] = useState<TemaAparelho>(preferencias.tema());
  const [fonte, setFonte] = useState<FonteAparelho>(preferencias.fonte());
  return (
    <div className="flex flex-col gap-4">
      <h2 className="font-display font-bold text-2xl">Este aparelho</h2>
      <p className="text-sm text-muted -mt-2">Vale só para este celular/computador, para qualquer usuário. Não precisa salvar. Abastecedores também acessam pelo menu do usuário.</p>
      <Grupo titulo="Tema">
        <Opcoes nome="Tema do aparelho" valor={tema} aoMudar={(v) => { preferencias.setTema(v); setTema(v); }} opcoes={[['config', 'Seguir o sistema'], ['auto', 'Automático'], ['claro', 'Claro'], ['escuro', 'Escuro']]} />
      </Grupo>
      <Grupo titulo="Tamanho da letra">
        <Opcoes nome="Letra do aparelho" valor={fonte} aoMudar={(v) => { preferencias.setFonte(v); setFonte(v); }} opcoes={[['config', 'Seguir o sistema'], ['normal', 'Normal'], ['grande', 'Grande'], ['muito_grande', 'Muito grande']]} />
      </Grupo>
    </div>
  );
}

// ---------------------------------------------------------------- SISTEMA E AUDITORIA

interface Sistema { versao: string; node: string; fuso: string; agora: string; contagens: Record<string, number>; fotos_bytes: number; banco_tamanho: string }
interface Aud { id: number; em: string; entidade: string; entidade_id: string | null; acao: string; usuario: string; antes: unknown; depois: unknown; justificativa?: string | null }

const ENTIDADES = [['', 'Tudo'], ['abastecimento', 'Abastecimentos'], ['movimento', 'Movimentos'], ['movimento_veiculo', 'Marcações'], ['veiculo', 'Veículos'], ['usuario', 'Usuários'], ['configuracao', 'Configurações'], ['motivo', 'Motivos']] as const;

function SecSistema() {
  const s = useQuery({ queryKey: ['sistema'], queryFn: () => api<Sistema>('/api/sistema') });
  const [ent, setEnt] = useState('');
  const a = useQuery({ queryKey: ['auditoria', ent], queryFn: () => api<Aud[]>(`/api/auditoria?limite=200${ent ? `&entidade=${ent}` : ''}`) });
  const [ver, setVer] = useState<Aud | null>(null);
  const mb = (b: number) => `${(b / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
  return (
    <div className="flex flex-col gap-4">
      <h2 className="font-display font-bold text-2xl">Sistema e auditoria</h2>
      <Grupo titulo="Situação">
        {!s.data ? <div className="skeleton h-20" /> : (
          <div className="grid grid-cols-2 tab:grid-cols-4 gap-3 text-sm">
            {[
              ['Versão', s.data.versao], ['Hora do servidor', formatDataHoraBR(s.data.agora)], ['Fuso', s.data.fuso ?? '—'], ['Node', s.data.node],
              ['Usuários ativos', formatInteiro(s.data.contagens.usuarios)], ['Veículos ativos', formatInteiro(s.data.contagens.veiculos)],
              ['Movimentos', formatInteiro(s.data.contagens.movimentos)], ['Lançamentos', formatInteiro(s.data.contagens.abastecimentos)],
              ['Banco de dados', s.data.banco_tamanho], ['Fotos', mb(s.data.fotos_bytes)],
            ].map(([r, v]) => <div key={r}><div className="text-muted text-xs">{r}</div><div className="font-semibold num text-lg">{v}</div></div>)}
          </div>
        )}
        <p className="text-xs text-muted">Backup diário do banco roda no serviço <code>backup</code> do docker compose (pasta <code>dados/backups</code>). Veja o README.</p>
      </Grupo>
      <Grupo titulo="Auditoria" dica="Toda criação, correção, exclusão e mudança de configuração fica registrada">
        <div className="flex gap-2 overflow-x-auto">
          {ENTIDADES.map(([k, r]) => <button key={k} className="chip shrink-0" aria-pressed={ent === k} onClick={() => setEnt(k)}>{r}</button>)}
        </div>
        <div className="overflow-x-auto max-h-[60dvh]">
          <table className="tabela">
            <thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Ação</th><th className="hidden tab:table-cell">Justificativa</th></tr></thead>
            <tbody>
              {a.data?.map((l) => (
                <tr key={l.id} className="clicavel" onClick={() => setVer(l)}>
                  <td className="whitespace-nowrap text-sm">{formatDataHoraBR(l.em)}</td>
                  <td>{l.usuario}</td>
                  <td>{l.entidade}</td>
                  <td><span className="pill pill-muted">{l.acao}</span></td>
                  <td className="hidden tab:table-cell text-sm">{l.justificativa ?? ''}</td>
                </tr>
              ))}
              {a.data && !a.data.length && <tr><td colSpan={5} className="text-muted">Nada registrado.</td></tr>}
            </tbody>
          </table>
        </div>
      </Grupo>
      <Sheet aberto={!!ver} aoFechar={() => setVer(null)} titulo={ver ? `${ver.entidade} · ${ver.acao}` : ''} largo>
        {ver && (
          <div className="grid gap-3 tab:grid-cols-2 text-xs">
            <div><div className="font-bold text-sm mb-1">Antes</div><pre className="bg-surface-2 p-2 rounded overflow-auto max-h-80 whitespace-pre-wrap">{ver.antes ? JSON.stringify(ver.antes, null, 2) : '—'}</pre></div>
            <div><div className="font-bold text-sm mb-1">Depois</div><pre className="bg-surface-2 p-2 rounded overflow-auto max-h-80 whitespace-pre-wrap">{ver.depois ? JSON.stringify(ver.depois, null, 2) : '—'}</pre></div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
