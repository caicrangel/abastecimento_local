import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CONFIG_PADRAO, configPublica, type Aparencia } from '@cbh/shared';
import { api, aoErroGlobal } from './api';
import { aplicarAparencia, aoMudarEsquemaDoSistema } from './tema';
import { irParaLogin, vigiarSessao } from './sessao';
import type { ConfigApp, Usuario } from './tipos';

interface Ctx {
  usuario: Usuario | null;
  carregando: boolean;
  config: ConfigApp;
  admin: boolean;
  /** perfil só de consulta */
  conferente: boolean;
  /** prévia ao vivo da aparência enquanto o admin edita em Configurações */
  setPrevia: (a: Aparencia | null) => void;
  recarregarUsuario: () => Promise<unknown>;
}

const C = createContext<Ctx | null>(null);
const padrao: ConfigApp = { ...configPublica(CONFIG_PADRAO), motivos: [] };

export function ProvedorApp({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api<Usuario>('/api/auth/me').catch(() => null),
    staleTime: 30_000,
    // confere a sessão ao voltar para o app e de minuto em minuto (usuário inativado, senha resetada, sessão vencida)
    refetchOnWindowFocus: 'always',
    refetchInterval: 60_000,
  });
  const usuario = me.data ?? null;
  const aparenciaPublica = useQuery({
    queryKey: ['aparencia'],
    queryFn: () => api<Aparencia>('/api/configuracoes/aparencia'),
    staleTime: 300_000,
  });
  const cfg = useQuery({
    queryKey: ['config-publica'],
    queryFn: () => api<ConfigApp>('/api/configuracoes/publico'),
    enabled: !!usuario && !usuario.trocar_senha,
    staleTime: 20_000,
    // campos extras / regras novas chegam no aparelho sem precisar recarregar
    refetchInterval: 30_000,
  });
  const [previa, setPrevia] = useState<Aparencia | null>(null);

  const config: ConfigApp = useMemo(() => {
    const base = cfg.data ?? { ...padrao, aparencia: aparenciaPublica.data ?? padrao.aparencia };
    return previa ? { ...base, aparencia: previa } : base;
  }, [cfg.data, aparenciaPublica.data, previa]);

  useEffect(() => {
    const ap = () => aplicarAparencia(config.aparencia);
    ap();
    return aoMudarEsquemaDoSistema(ap);
  }, [config.aparencia]);

  useEffect(() => vigiarSessao(), []);

  // sessão perdida no meio do uso: recomeça a página na tela de login (nada do usuário fica na memória)
  const idAtual = useRef<string | null>(null);
  useEffect(() => {
    if (me.isLoading) return;
    const id = usuario?.id ?? null;
    if (idAtual.current && idAtual.current !== id) irParaLogin();
    idAtual.current = id;
  }, [usuario?.id, me.isLoading]);

  useEffect(
    () =>
      aoErroGlobal((e) => {
        if (e.codigo === 'NAO_AUTENTICADO' && idAtual.current) irParaLogin();
        if (e.codigo === 'TROCAR_SENHA') qc.invalidateQueries({ queryKey: ['me'] });
      }),
    [qc],
  );

  const valor: Ctx = {
    usuario,
    carregando: me.isLoading,
    config,
    admin: usuario?.perfil === 'ADMIN',
    conferente: usuario?.perfil === 'CONFERENTE',
    setPrevia,
    recarregarUsuario: () => me.refetch(),
  };
  return <C.Provider value={valor}>{children}</C.Provider>;
}

export function useApp() {
  const c = useContext(C);
  if (!c) throw new Error('fora do ProvedorApp');
  return c;
}
