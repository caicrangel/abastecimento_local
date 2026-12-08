import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { formatDataBR, ROTULO_PERFIL } from '@cbh/shared';
import { useApp } from '../lib/contexto';
import { useEstado } from '../lib/dados';
import { doUsuario, fila, type ItemFila } from '../lib/fila';
import { sair } from '../lib/sessao';
import { preferencias, temaEscuroAgora, type TemaAparelho } from '../lib/tema';
import { Logo } from './Marca';
import { IcAjustes, IcCalendario, IcEnvio, IcExpandir, IcGrafico, IcLua, IcOnibus, IcPainel, IcRecolher, IcSair, IcSol, IcUsuario } from './Icones';
import { Sheet } from './Sheet';

// O abastecedor trabalha todo no Painel (quadro → lançar / não abasteceu); Resumo é só informativo.
const NAV_ABASTECEDOR = [
  { to: '/', rotulo: 'Painel', Ic: IcPainel, end: true },
  { to: '/movimentos', rotulo: 'Movimentos', Ic: IcCalendario },
  { to: '/resumo', rotulo: 'Resumo da noite', curto: 'Resumo', Ic: IcGrafico },
];
const NAV_ADMIN = [
  { to: '/', rotulo: 'Painel', Ic: IcPainel, end: true },
  { to: '/movimento', rotulo: 'Movimentos', Ic: IcCalendario },
  { to: '/relatorios', rotulo: 'Relatórios', Ic: IcGrafico },
  { to: '/cadastros', rotulo: 'Cadastros', Ic: IcOnibus },
  { to: '/configuracoes', rotulo: 'Configurações', curto: 'Config.', Ic: IcAjustes },
];

/** Itens da fila deste aparelho que são do usuário logado (outro usuário no mesmo aparelho não vê nem envia). */
// conferente: só consulta
type ItemNav = { to: string; rotulo: string; curto?: string; Ic: (p: { tamanho?: number }) => ReactNode; end?: boolean };
const NAV_CONFERENTE: ItemNav[] = [
  { to: '/movimento', rotulo: 'Movimentos', Ic: IcCalendario },
  { to: '/relatorios', rotulo: 'Relatórios', Ic: IcGrafico },
];

export function useFila() {
  const { usuario } = useApp();
  const [itens, setItens] = useState<ItemFila[]>(fila.itens());
  useEffect(() => {
    const desfazer = fila.assinar(setItens);
    return () => {
      desfazer();
    };
  }, []);
  return itens.filter((i) => doUsuario(i, usuario?.id));
}

/** Tema claro/escuro que está na tela agora (segue o atributo data-theme, que a aparência aplica). */
function useTemaEscuro() {
  const [escuro, setEscuro] = useState(temaEscuroAgora());
  useEffect(() => {
    const obs = new MutationObserver(() => setEscuro(temaEscuroAgora()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  return escuro;
}

/** Menu lateral recolhido: escolha deste aparelho, senão o padrão de Configurações > Aparência. */
function useMenuRecolhido(padrao: boolean) {
  const [pref, setPref] = useState(preferencias.menuRecolhido());
  useEffect(() => {
    const f = () => setPref(preferencias.menuRecolhido());
    window.addEventListener('cbh-preferencias', f);
    return () => window.removeEventListener('cbh-preferencias', f);
  }, []);
  return [pref ?? padrao, (r: boolean) => preferencias.setMenuRecolhido(r)] as const;
}

export function Shell({ children }: { children: ReactNode }) {
  const { usuario, admin, conferente, config } = useApp();
  const estado = useEstado();
  const filaItens = useFila();
  const [menu, setMenu] = useState(false);
  const nav: ItemNav[] = admin ? NAV_ADMIN : conferente ? NAV_CONFERENTE : NAV_ABASTECEDOR;
  const mov = estado.data?.movimento;
  const aguardando = filaItens.length;

  const iniciais = (usuario?.nome ?? '?').split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  const a = config.aparencia;
  const escuro = useTemaEscuro();
  const [recolhido, setRecolhido] = useMenuRecolhido(a.menu_recolhido);
  const trocarTema = () => preferencias.setTema(escuro ? 'claro' : 'escuro');

  return (
    <div className="min-h-dvh desk:pl-[var(--menu-w)]" style={{ '--menu-w': recolhido ? '76px' : '248px' } as React.CSSProperties}>
      {/* menu lateral (computador) */}
      <aside className={`nav-lateral-wrap hidden desk:flex fixed inset-y-0 left-0 w-[var(--menu-w)] flex-col border-r border-line bg-surface pt-4 pb-3 z-40 transition-[width] duration-200 ${recolhido ? 'px-2.5 recolhido' : 'px-3'}`} data-testid="menu-lateral" data-recolhido={recolhido}>
        <Link to="/" className={`marca-lateral ${recolhido ? 'justify-center pb-4' : 'flex-col items-start px-2 pb-5'}`} title={a.nome_app}>
          {recolhido ? (
            a.logo ? <span className="logo-fundo logo-mini"><Logo className="w-10 h-10 !object-cover object-left" /></span> : <Logo className="w-11 h-11" />
          ) : a.logo ? (
            <>
              <span className="logo-fundo max-w-full"><Logo className="h-20 max-w-full object-left" /></span>
              <span className="leading-tight min-w-0 w-full">
                <b className="block font-display text-lg tracking-wide truncate">{a.nome_app}</b>
                <span className="block text-xs text-muted truncate">{a.empresa}</span>
              </span>
            </>
          ) : (
            <span className="flex items-center gap-2.5 min-w-0">
              <Logo className="w-9 h-9 shrink-0" />
              <span className="leading-tight min-w-0">
                <b className="block font-display text-xl tracking-wide truncate">{a.nome_app}</b>
                <span className="block text-xs text-muted truncate">{a.empresa}</span>
              </span>
            </span>
          )}
        </Link>
        <nav className="nav-lateral flex flex-col gap-0.5" aria-label="Menu principal">
          {nav.map(({ to, rotulo, Ic, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? 'ativo' : '')} title={recolhido ? rotulo : undefined} aria-label={recolhido ? rotulo : undefined}>
              <Ic tamanho={20} /> <span className="rotulo">{rotulo}</span>
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-0.5 nav-lateral">
          <button type="button" onClick={trocarTema} title={recolhido ? (escuro ? 'Tema claro' : 'Tema escuro') : undefined} aria-label={escuro ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'} data-testid="alternar-tema">
            {escuro ? <IcSol tamanho={20} /> : <IcLua tamanho={20} />} <span className="rotulo">{escuro ? 'Tema claro' : 'Tema escuro'}</span>
          </button>
          <button type="button" onClick={() => setRecolhido(!recolhido)} title={recolhido ? 'Abrir menu' : undefined} aria-label={recolhido ? 'Abrir menu' : 'Recolher menu'} aria-expanded={!recolhido} data-testid="recolher-menu">
            {recolhido ? <IcExpandir tamanho={20} /> : <IcRecolher tamanho={20} />} <span className="rotulo">Recolher menu</span>
          </button>
        </div>
        <button className={`mt-2 flex items-center gap-3 rounded-[var(--r-sm)] p-2 text-left hover:bg-surface-2 transition-colors ${recolhido ? 'justify-center' : ''}`} onClick={() => setMenu(true)} title={recolhido ? usuario?.nome : undefined} aria-label={recolhido ? `Menu de ${usuario?.nome ?? 'usuário'}` : undefined}>
          <span className="grid place-items-center w-9 h-9 shrink-0 rounded-full bg-[color-mix(in_srgb,var(--accent)_22%,var(--surface))] font-bold text-sm">{iniciais}</span>
          {!recolhido && (
            <span className="min-w-0 leading-tight">
              <b className="block truncate text-[0.95rem]">{usuario?.nome}</b>
              <span className="block text-xs text-muted">{usuario ? ROTULO_PERFIL[usuario.perfil] : ''}</span>
            </span>
          )}
        </button>
      </aside>

      {/* cabeçalho */}
      <header className="topo sticky top-0 z-30 border-b border-line bg-[color-mix(in_srgb,var(--bg)_88%,transparent)] backdrop-blur-md pt-[env(safe-area-inset-top)]">
        <div className="mx-auto max-w-[var(--conteudo-max)] flex items-center gap-2 px-[var(--gutter)] h-14">
          <Link to="/" className="desk:hidden flex items-center gap-2 min-w-0">
            {a.logo ? <span className="logo-fundo shrink-0"><Logo className="h-9 max-w-28" /></span> : <Logo className="w-8 h-8 shrink-0" />}
            <b className={`font-display text-lg tracking-wide truncate ${a.logo ? 'hidden tab:block' : ''}`}>{a.nome_app}</b>
          </Link>
          <div className="flex items-center gap-2 ml-auto desk:ml-0 min-w-0" data-testid="cabecalho-movimento">
            {mov ? (
              <>
                <span className="hidden desk:inline text-sm text-muted">Movimento</span>
                <span className="num text-lg font-bold">{formatDataBR(mov.data_referencia)}</span>
                <span className={`pill ${mov.status === 'ABERTO' ? 'pill-ok' : 'pill-muted'}`}>{mov.status === 'ABERTO' ? 'Aberto' : 'Fechado'}</span>
              </>
            ) : estado.data ? (
              <span className="pill pill-muted">Sem movimento</span>
            ) : null}
          </div>
          {aguardando > 0 && (
            <Link to="/envios" className="pill pill-warn ml-1 !py-1.5" data-testid="fila-indicador">
              <IcEnvio tamanho={16} /> {aguardando}<span className="hidden tab:inline"> aguardando envio</span>
            </Link>
          )}
          <button className="btn btn-ghost btn-sm !px-2.5 ml-auto" onClick={() => setMenu(true)} aria-label="Menu do usuário" data-testid="menu-usuario">
            <IcUsuario tamanho={18} /> <span className="hidden tab:inline max-w-40 truncate">{usuario?.nome.split(' ')[0]}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[var(--conteudo-max)] px-[var(--gutter)] pt-5 desk:pt-7 pb-[calc(var(--nav-h)+6rem+env(safe-area-inset-bottom))] desk:pb-24">{children}</main>

      {/* navegação inferior (celular/tablet) */}
      <nav className="nav-inferior desk:hidden" aria-label="Navegação">
        {nav.map(({ to, rotulo, curto, Ic, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? 'ativo' : '')}>
            <Ic />
            <span>{curto ?? rotulo}</span>
          </NavLink>
        ))}
      </nav>

      <MenuUsuario aberto={menu} aoFechar={() => setMenu(false)} />
    </div>
  );
}

function MenuUsuario({ aberto, aoFechar }: { aberto: boolean; aoFechar: () => void }) {
  const { usuario, conferente } = useApp();
  const [tema, setTema] = useState<TemaAparelho>(preferencias.tema());
  const pendentesEnvio = useFila().filter((i) => i.status === 'aguardando').length;
  const [confirmarSair, setConfirmarSair] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const clicarSair = () => {
    if (pendentesEnvio && !confirmarSair) return setConfirmarSair(true);
    setSaindo(true);
    void sair();
  };
  return (
    <Sheet aberto={aberto} aoFechar={aoFechar} titulo={usuario?.nome} id="menu">
      <p className="text-muted -mt-2 mb-4">{usuario?.login} · {usuario ? ROTULO_PERFIL[usuario.perfil] : ''}</p>
      <div className="flex flex-col gap-2">
        <fieldset className="mb-2">
          <legend className="campo-label">Tema neste aparelho</legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['config', 'Padrão do sistema'],
                ['auto', 'Automático'],
                ['claro', 'Claro'],
                ['escuro', 'Escuro'],
              ] as [TemaAparelho, string][]
            ).map(([v, r]) => (
              <button key={v} className="chip" aria-pressed={tema === v} onClick={() => { preferencias.setTema(v); setTema(v); }}>{r}</button>
            ))}
          </div>
        </fieldset>
        {!conferente && <Link className="btn btn-soft btn-block" to="/envios" onClick={aoFechar}><IcEnvio /> Pendências de envio</Link>}
        <Link className="btn btn-soft btn-block" to="/trocar-senha" onClick={aoFechar}>Trocar senha</Link>
        {confirmarSair && (
          <p className="rounded-xl bg-bad/10 p-3 text-sm" data-testid="aviso-sair-pendentes">
            Você tem <b>{pendentesEnvio}</b> lançamento(s) ainda não enviado(s). Eles ficam guardados neste aparelho e são enviados quando você entrar de novo. Toque em <b>Sair</b> outra vez para confirmar.
          </p>
        )}
        <button className="btn btn-ghost btn-block" onClick={clicarSair} disabled={saindo} data-testid="sair"><IcSair /> {saindo ? 'Saindo…' : 'Sair'}</button>
      </div>
    </Sheet>
  );
}
