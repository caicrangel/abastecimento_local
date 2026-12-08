import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import type { Usuario } from '../lib/tipos';
import { avisarEntrada } from '../lib/sessao';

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
    <div className="min-h-dvh flex flex-col tab:items-center tab:justify-center p-[var(--pad)] pt-[calc(env(safe-area-inset-top)+2rem)]">
      <div className="w-full tab:max-w-[420px] tab:card tab:card-pad tab:!p-8">
        <div className="flex items-center gap-3 mb-8">
          <img src="/icone.svg" alt="" className="w-14 h-14" />
          <div>
            <h1 className="font-display text-3xl font-bold tracking-wide leading-none">{config.aparencia.nome_app}</h1>
            <p className="text-muted">{config.aparencia.empresa}</p>
          </div>
        </div>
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
          <button className="btn btn-primary btn-lg btn-block mt-2" disabled={enviando || !login || !senha}>Entrar</button>
        </form>
      </div>
    </div>
  );
}
