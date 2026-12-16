import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import type { Usuario } from '../lib/tipos';
import { avisarEntrada } from '../lib/sessao';
import { Logo } from '../components/Marca';
import { IcBomba, IcCadeado, IcOlho, IcUsuario } from '../components/Icones';

export function Login() {
  const { config } = useApp();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [login, setLogin] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [verSenha, setVerSenha] = useState(false);
  const [caps, setCaps] = useState(false);

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const u = await api<Usuario>('/api/auth/login', { method: 'POST', json: { login, senha } });
      qc.setQueryData(['me'], u);
      avisarEntrada();
      await qc.invalidateQueries({ queryKey: ['config-publica'] });
      nav('/', { replace: true });
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="login min-h-dvh grid desk:grid-cols-[minmax(0,1.1fr)_minmax(460px,1fr)]">
      <aside className="login-painel hidden desk:flex" aria-hidden="true">
        <div className="flex items-center gap-4 relative">
          {/* a logo da empresa vai num fundo claro para não sumir no painel escuro */}
          {config.aparencia.logo ? <span className="rounded-xl bg-white p-2.5 shadow-sm"><Logo className="h-14 max-w-[200px]" /></span> : <Logo className="w-11 h-11" />}
          <span className="leading-tight">
            <b className="block font-display text-2xl tracking-wide">{config.aparencia.nome_app}</b>
            <span className="text-sm opacity-70">{config.aparencia.empresa}</span>
          </span>
        </div>
        <Marcador className="login-marcador" />
        {/* o quadro da frota, apagado ao fundo */}
        <div className="login-quadro">
          {QUADRO.map(([n, st]) => <span key={n} data-s={st}>{n}</span>)}
        </div>
      </aside>

      <main className="login-lado flex flex-col justify-center items-center px-[var(--gutter)] py-10 pt-[calc(env(safe-area-inset-top)+2.5rem)]">
        <div className="w-full max-w-[420px]">
          {config.aparencia.logo ? (
            <div className="flex flex-col items-center text-center gap-3 mb-8" data-testid="login-logo">
              <span className="logo-fundo"><Logo className="h-24 desk:h-28 max-w-[280px]" /></span>
              <div className="desk:hidden">
                <p className="font-display text-2xl font-bold tracking-wide leading-none">{config.aparencia.nome_app}</p>
                <p className="text-muted text-sm">{config.aparencia.empresa}</p>
              </div>
            </div>
          ) : (
            <div className="login-faixa desk:hidden mb-6" aria-hidden="true">
              <Marcador className="login-marcador" />
              <div className="text-center -mt-1">
                <p className="font-display text-2xl font-bold tracking-wide leading-none">{config.aparencia.nome_app}</p>
                <p className="text-sm opacity-70 mt-1">{config.aparencia.empresa}</p>
              </div>
            </div>
          )}
          <div className="login-cartao">
            <h1 className="font-display text-[2.1rem] font-bold leading-none">Entrar</h1>
            <p className="text-muted mt-1.5 mb-6">Use o usuário e a senha que o administrador passou para você.</p>
            <form onSubmit={entrar} className="flex flex-col gap-4" noValidate>
              <div>
                <label className="campo-label" htmlFor="login">Usuário</label>
                <div className="login-campo">
                  <IcUsuario tamanho={20} />
                  <input id="login" className="input" autoCapitalize="none" autoCorrect="off" autoComplete="username" spellCheck={false} value={login} onChange={(e) => setLogin(e.target.value)} required />
                </div>
              </div>
              <div>
                <label className="campo-label" htmlFor="senha">Senha</label>
                <div className="login-campo">
                  <IcCadeado tamanho={20} />
                  <input
                    id="senha"
                    className="input"
                    type={verSenha ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    onKeyUp={(e) => setCaps(e.getModifierState('CapsLock'))}
                    onBlur={() => setVerSenha(false)}
                    required
                  />
                  <button type="button" className="login-olho" onClick={() => setVerSenha((v) => !v)} aria-label={verSenha ? 'Esconder senha' : 'Mostrar senha'} aria-pressed={verSenha} data-testid="ver-senha">
                    <IcOlho tamanho={20} />
                  </button>
                </div>
                {caps && <p className="campo-dica text-warn font-semibold" data-testid="caps-lock">Caps Lock ligado</p>}
              </div>
              {erro && <p className="campo-erro" role="alert" data-testid="erro-login">{erro}</p>}
              <button className="btn btn-primary btn-lg btn-block mt-2" disabled={enviando || !login || !senha}><IcBomba tamanho={20} /> {enviando ? 'Entrando…' : 'Entrar'}</button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * Marcador de combustível (como o do painel do ônibus): o ponteiro sobe do vazio ao cheio ao abrir a tela.
 * Decorativo; sem animação para quem pediu menos movimento.
 */
/** nível em que o ponteiro para (quase cheio) */
const NIVEL = 0.88;

function Marcador({ className = '' }: { className?: string }) {
  const cx = 160;
  const cy = 160;
  const r = 128;
  // arco de 180° (vazio à esquerda, cheio à direita)
  const ponto = (frac: number, raio: number) => {
    const a = Math.PI * (1 - frac);
    return [cx + raio * Math.cos(a), cy - raio * Math.sin(a)] as const;
  };
  const arco = (de: number, ate: number, raio: number) => {
    const [x1, y1] = ponto(de, raio);
    const [x2, y2] = ponto(ate, raio);
    return `M ${x1} ${y1} A ${raio} ${raio} 0 0 1 ${x2} ${y2}`;
  };
  const marcas = Array.from({ length: 17 }, (_, i) => i / 16);
  return (
    <svg viewBox="0 0 320 200" className={className} role="presentation">
      <path d={arco(0, 1, r)} className="m-trilho" />
      <path d={arco(0, 0.16, r)} className="m-reserva" />
      <path d={arco(0.16, NIVEL, r)} className="m-nivel" pathLength={1} />
      {marcas.map((f) => {
        const longa = f === 0 || f === 0.5 || f === 1 || f === 0.25 || f === 0.75;
        const [x1, y1] = ponto(f, r - 16);
        const [x2, y2] = ponto(f, r - (longa ? 34 : 24));
        return <line key={f} x1={x1} y1={y1} x2={x2} y2={y2} className={longa ? 'm-marca longa' : 'm-marca'} />;
      })}
      {(
        [
          [0, 'E'],
          [0.5, '½'],
          [1, 'F'],
        ] as const
      ).map(([f, t]) => {
        const [x, y] = ponto(f, r - 52);
        return <text key={t} x={x} y={y + 7} className="m-letra">{t}</text>;
      })}
      {/* bomba no centro */}
      <g transform={`translate(${cx - 14} ${cy - 54}) scale(1.15)`} className="m-bomba">
        <path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 21h13M15 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3M7 8h5" />
      </g>
      <g className="m-ponteiro" style={{ transformOrigin: `${cx}px ${cy}px`, ['--fim' as string]: `${NIVEL * 180}deg` }}>
        <line x1={cx} y1={cy} x2={cx - r + 30} y2={cy} />
      </g>
      <circle cx={cx} cy={cy} r={9} className="m-eixo" />
    </svg>
  );
}

// quadro decorativo da tela de entrada: abastecidos, um não abastecido, e os que faltam
const QUADRO: [string, 'ok' | 'bad' | 'pend'][] = Array.from({ length: 48 }, (_, i) => {
  const n = String(2101 + i * 3);
  const s = i === 17 ? 'bad' : i < 27 && i % 9 !== 4 ? 'ok' : 'pend';
  return [n, s] as [string, 'ok' | 'bad' | 'pend'];
});
