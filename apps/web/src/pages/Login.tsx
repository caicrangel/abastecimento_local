import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import type { Usuario } from '../lib/tipos';
import { avisarEntrada } from '../lib/sessao';
import { Logo } from '../components/Marca';

export function Login() {
  const { config } = useApp();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [login, setLogin] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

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
    <div className="min-h-dvh grid desk:grid-cols-[minmax(0,1.15fr)_minmax(440px,1fr)] bg-bg">
      <aside className="login-painel hidden desk:flex" aria-hidden="true">
        <div className="flex items-center gap-4">
          {/* a logo da empresa vai num fundo claro para não sumir no painel escuro */}
          {config.aparencia.logo ? <span className="rounded-xl bg-white p-2.5 shadow-sm"><Logo className="h-16 max-w-[220px]" /></span> : <Logo className="w-11 h-11" />}
          <span className="leading-tight">
            <b className="block font-display text-2xl tracking-wide">{config.aparencia.nome_app}</b>
            <span className="text-sm opacity-70">{config.aparencia.empresa}</span>
          </span>
        </div>
        <div className="login-quadro">
          {QUADRO.map(([n, s]) => <span key={n} data-s={s}>{n}</span>)}
        </div>
        <p className="max-w-[34ch] text-[1.05rem] leading-snug opacity-80">Cada número é um veículo da frota. A noite termina quando o quadro inteiro estiver conferido.</p>
      </aside>

      <div className="flex flex-col justify-center items-center px-[var(--gutter)] py-10 pt-[calc(env(safe-area-inset-top)+2.5rem)]">
        <div className="w-full max-w-[400px]">
          {config.aparencia.logo ? (
            <div className="flex flex-col items-center text-center gap-3 mb-10" data-testid="login-logo">
              <span className="logo-fundo"><Logo className="h-28 desk:h-32 max-w-[300px]" /></span>
              <div className="desk:hidden">
                <p className="font-display text-2xl font-bold tracking-wide leading-none">{config.aparencia.nome_app}</p>
                <p className="text-muted text-sm">{config.aparencia.empresa}</p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 mb-10 desk:hidden">
              <Logo className="w-14 h-14" />
              <div>
                <p className="font-display text-3xl font-bold tracking-wide leading-none">{config.aparencia.nome_app}</p>
                <p className="text-muted">{config.aparencia.empresa}</p>
              </div>
            </div>
          )}
          <h1 className="font-display text-[2rem] font-bold leading-tight">Entrar</h1>
          <p className="text-muted mb-7">Use o usuário e a senha que o administrador passou para você.</p>
          <form onSubmit={entrar} className="flex flex-col gap-4" noValidate>
            <div>
              <label className="campo-label" htmlFor="login">Usuário</label>
              <input id="login" className="input" autoCapitalize="none" autoCorrect="off" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} required />
            </div>
            <div>
              <label className="campo-label" htmlFor="senha">Senha</label>
              <input id="senha" className="input" type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
            </div>
            {erro && <p className="campo-erro" role="alert" data-testid="erro-login">{erro}</p>}
            <button className="btn btn-primary btn-lg btn-block mt-2" disabled={enviando || !login || !senha}>{enviando ? 'Entrando…' : 'Entrar'}</button>
          </form>
        </div>
      </div>
    </div>
  );
}

// quadro decorativo da tela de entrada: abastecidos, um não abastecido, e os que faltam
const QUADRO: [string, 'ok' | 'bad' | 'pend'][] = Array.from({ length: 40 }, (_, i) => {
  const n = String(2101 + i * 3);
  const s = i === 17 ? 'bad' : i < 27 && i % 9 !== 4 ? 'ok' : 'pend';
  return [n, s] as [string, 'ok' | 'bad' | 'pend'];
});
