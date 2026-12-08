import { useEffect, type ReactElement } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ProvedorApp, useApp } from './lib/contexto';
import { fila, processarFila } from './lib/fila';
import { Shell } from './components/Shell';
import { ProvedorToast, useToast } from './components/Toast';
import { Login } from './pages/Login';
import { TrocarSenha } from './pages/TrocarSenha';
import { PainelAbastecedor } from './pages/PainelAbastecedor';
import { Lancar } from './pages/Lancar';
import { Resumo } from './pages/Resumo';
import { Movimentos } from './pages/Movimentos';
import { MeusLancamentos } from './pages/MeusLancamentos';
import { PainelAdmin } from './pages/PainelAdmin';
import { Movimento } from './pages/Movimento';
import { Relatorios } from './pages/Relatorios';
import { Cadastros } from './pages/Cadastros';
import { Configuracoes } from './pages/Configuracoes';
import { PendenciasEnvio } from './pages/PendenciasEnvio';

export function App() {
  return (
    <ProvedorApp>
      <ProvedorToast>
        <Rotas />
      </ProvedorToast>
    </ProvedorApp>
  );
}

/** Reenvio automático da fila local: a cada 5 s e quando a rede volta. */
function ReenvioFila() {
  const { usuario } = useApp();
  const usuarioId = usuario?.id ?? '';
  const toast = useToast();
  const qc = useQueryClient();
  useEffect(() => {
    fila.carregar();
    const rodar = (forcar = false) =>
      processarFila(usuarioId, forcar, (i) => {
        toast(`${i.numero_ordem} enviado`, 'sucesso');
        qc.invalidateQueries();
      });
    const t = setInterval(() => rodar(), 5000);
    const online = () => rodar(true);
    window.addEventListener('online', online);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', online);
    };
  }, [toast, qc, usuarioId]);
  return null;
}

function Rotas() {
  const { usuario, carregando, admin, conferente } = useApp();
  const loc = useLocation();
  if (carregando) {
    return (
      <div className="min-h-dvh grid place-items-center">
        <div className="skeleton w-48 h-6" />
      </div>
    );
  }
  if (!usuario) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ de: loc.pathname }} />} />
      </Routes>
    );
  }
  if (usuario.trocar_senha) {
    return (
      <Routes>
        <Route path="/trocar-senha" element={<TrocarSenha obrigatoria />} />
        <Route path="*" element={<Navigate to="/trocar-senha" replace />} />
      </Routes>
    );
  }
  if (conferente) {
    // só consulta: movimentos (lista, detalhe, fotos) e relatórios
    return (
      <Shell>
        <Routes>
          <Route path="/movimento" element={<Movimento />} />
          <Route path="/relatorios" element={<Relatorios />} />
          <Route path="/trocar-senha" element={<TrocarSenha />} />
          <Route path="*" element={<Navigate to="/movimento" replace />} />
        </Routes>
      </Shell>
    );
  }
  const soAdmin = (el: ReactElement) => (admin ? el : <Navigate to="/" replace />);
  return (
    <Shell>
      <ReenvioFila />
      <Routes>
        <Route path="/" element={admin ? <PainelAdmin /> : <PainelAbastecedor />} />
        <Route path="/quadro" element={<PainelAbastecedor />} />
        <Route path="/lancar" element={<Lancar />} />
        <Route path="/meus" element={<MeusLancamentos />} />
        <Route path="/resumo" element={<Resumo />} />
        <Route path="/movimentos" element={<Movimentos />} />
        <Route path="/movimentos/:id" element={<Movimentos />} />
        <Route path="/envios" element={<PendenciasEnvio />} />
        <Route path="/trocar-senha" element={<TrocarSenha />} />
        <Route path="/movimento" element={soAdmin(<Movimento />)} />
        <Route path="/relatorios" element={soAdmin(<Relatorios />)} />
        <Route path="/cadastros/*" element={soAdmin(<Cadastros />)} />
        <Route path="/configuracoes/*" element={soAdmin(<Configuracoes />)} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
