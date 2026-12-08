import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, mensagemErro } from '../lib/api';
import { sair } from '../lib/sessao';
import { useApp } from '../lib/contexto';
import { CabecalhoPagina } from '../components/Pagina';
import { useToast } from '../components/Toast';

export function TrocarSenha({ obrigatoria }: { obrigatoria?: boolean }) {
  const { recarregarUsuario, usuario } = useApp();
  const toast = useToast();
  const nav = useNavigate();
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [conf, setConf] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    if (nova.length < 6) return setErro('A nova senha precisa de pelo menos 6 caracteres.');
    if (nova !== conf) return setErro('A confirmação não confere.');
    try {
      await api('/api/auth/trocar-senha', { method: 'POST', json: { senha_atual: atual, nova_senha: nova } });
      toast('Senha alterada', 'sucesso');
      await recarregarUsuario();
      nav('/', { replace: true });
    } catch (e) {
      setErro(mensagemErro(e));
    }
  };

  return (
    <div className={obrigatoria ? 'min-h-dvh flex flex-col items-center justify-center px-[var(--gutter)] py-10 pt-[calc(env(safe-area-inset-top)+2rem)]' : 'pagina'}>
      {!obrigatoria && <CabecalhoPagina titulo="Trocar senha" sub="Ao salvar, as suas sessões em outros aparelhos são encerradas." />}
      <div className={`w-full ${obrigatoria ? 'max-w-[420px]' : 'max-w-[520px] card card-pad'}`}>
        {obrigatoria && <h1 className="font-display text-[2rem] font-bold leading-tight">Crie sua senha</h1>}
        {obrigatoria && <p className="text-muted mb-3">Olá, {usuario?.nome}. A senha provisória precisa ser trocada antes de continuar.</p>}
        <form onSubmit={salvar} className="flex flex-col gap-4 mt-2">
          <div>
            <label className="campo-label" htmlFor="atual">{obrigatoria ? 'Senha provisória' : 'Senha atual'}</label>
            <input id="atual" className="input" type="password" autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} />
          </div>
          <div>
            <label className="campo-label" htmlFor="nova">Nova senha</label>
            <input id="nova" className="input" type="password" autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} />
            <p className="campo-dica">Mínimo de 6 caracteres.</p>
          </div>
          <div>
            <label className="campo-label" htmlFor="conf">Repita a nova senha</label>
            <input id="conf" className="input" type="password" autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} />
          </div>
          {erro && <p className="campo-erro" role="alert">{erro}</p>}
          <button className="btn btn-primary btn-lg btn-block">Salvar senha</button>
          {obrigatoria && (
            <button type="button" className="btn btn-ghost btn-block" onClick={() => void sair()}>Sair</button>
          )}
        </form>
      </div>
    </div>
  );
}
