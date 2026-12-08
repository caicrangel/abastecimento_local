import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useApp } from './contexto';
import type { EstadoAtual } from './tipos';

/** Estado do movimento (quadro) com atualização automática (padrão 10 s). */
export function useEstado() {
  const { config, usuario } = useApp();
  return useQuery({
    queryKey: ['estado'],
    queryFn: () => api<EstadoAtual>('/api/movimentos/atual'),
    enabled: !!usuario,
    refetchInterval: config.intervalo_atualizacao_s * 1000,
    refetchIntervalInBackground: false,
  });
}

export function vibrar(padrao: number | number[], permitido = true) {
  if (permitido && 'vibrate' in navigator) {
    try {
      navigator.vibrate(padrao);
    } catch {
      /* iPhone não tem */
    }
  }
}
