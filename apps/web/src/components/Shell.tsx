import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { formatDataBR, ROTULO_PERFIL } from '@cbh/shared';
import { useApp } from '../lib/contexto';
import { useEstado } from '../lib/dados';
import { doUsuario, fila, type ItemFila } from '../lib/fila';
import { sair } from '../lib/sessao';
import { preferencias, type TemaAparelho } from '../lib/tema';
import { IcAjustes, IcCalendario, IcEnvio, IcGrafico, IcLista, IcOnibus, IcPainel, IcSair, IcUsuario } from './Icones';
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

export function Shell({ children }: { children: ReactNode }) {
  const { usuario, admin, conferente, config } = useApp();
  const estado = useEstado();
  const filaItens = useFila();
  const [menu, setMenu] = useState(false);
  const nav: ItemNav[] = admin ? NAV_ADMIN : conferente ? NAV_CONFERENTE : NAV_ABASTECEDOR;
  const mov = estado.data?.movimento;
  const aguardando = filaItens.length;

  return (
    <div className="min-h-dvh desk:pl-[240px]">
      {/* menu lateral (computador) */}
      <aside className="nav-lateral-wrap hidden desk:flex fixed inset-y-0 left-0 w-[240px] flex-col gap-1 border-r border-line bg-surface p-3 pt-4 z-40">
        <Link to="/" className="flex items-center gap-2.5 px-2 pb-4">
          <img src="/icone.svg" alt="" className="w-9 h-9" />
          <span className="leading-tight">
            <b className="block font-display text-xl tracking-wide">{config.aparencia.nome_app}</b>
            <span className="text-xs text-muted">{config.aparencia.empresa}</span>
          </span>
        </Link>
        <nav className="nav-lateral flex flex-col gap-1" aria-label="Menu principal">
          {nav.map(({ to, rotulo, Ic, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? 'ativo' : '')}>
              <Ic /> {rotulo}
            </NavLink>
          ))}
          {admin && (
            <NavLink to="/meus" className={({ isActive }) => (isActive ? 'ativo' : '')}>
              <IcLista /> Meus lançamentos
            </NavLink>
          )}
        </nav>
        <div className="mt-auto">
          <button className="btn btn-ghost btn-block justify-start" onClick={() => setMenu(true)}><IcUsuario /> {usuario?.nome}</button>
        </div>
      </aside>

      {/* cabeçalho */}
      <header className="topo sticky top-0 z-30 border-b border-line bg-[color-mix(in_srgb,var(--bg)_92%,transparent)] backdrop-blur pt-[env(safe-area-inset-top)]">
        <div className="mx-auto max-w-[1440px] flex items-center gap-2 px-[var(--pad)] h-14">
          <Link to="/" className="desk:hidden flex items-center gap-2 min-w-0">
            <img src="/icone.svg" alt="" className="w-8 h-8 shrink-0" />
            <b className="font-display text-lg tracking-wide truncate">{config.aparencia.nome_app}</b>
          </Link>
          <div className="flex items-center gap-2 ml-auto desk:ml-0 min-w-0" data-testid="cabecalho-movimento">
            {mov ? (
              <>
                <span className="num text-lg font-bold">{formatDataBR(mov.data_referencia)}</span>
                <span className={`pill ${mov.status === 'ABERTO' ? 'pill-ok' : 'pill-muted'}`}>{mov.status === 'ABERTO' ? 'Aberto' : 'Fechado'}</span>
              </>
            ) : estado.data ? (
              <span className="pill pill-muted">Sem movimento</span>
            ) : null}
          </div>
          {aguardando > 0 && (
            <Link to="/envios" className="pill pill-warn ml-1 !py-1.5" data-testid="fila-indicador">
              <IcEnvio tamanho={16} /> {aguardando} aguardando envio
            </Link>
          )}
          <button className="btn btn-ghost btn-sm !px-2.5 ml-auto desk:ml-auto" onClick={() => setMenu(true)} aria-label="Menu do usuário" data-testid="menu-usuario">
            <IcUsuario /> <span className="hidden tab:inline max-w-32 truncate">{usuario?.nome.split(' ')[0]}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-[var(--pad)] pt-4 pb-[calc(var(--nav-h)+6rem+env(safe-area-inset-bottom))] desk:pb-24">{children}</main>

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
