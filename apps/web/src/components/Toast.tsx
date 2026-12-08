import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { IcAlerta, IcCheck } from './Icones';
import { useApp } from '../lib/contexto';
import { vibrar } from '../lib/dados';

type Tipo = 'sucesso' | 'erro' | 'info';
interface T {
  id: number;
  texto: string;
  tipo: Tipo;
}
const C = createContext<(texto: string, tipo?: Tipo) => void>(() => undefined);

export function ProvedorToast({ children }: { children: ReactNode }) {
  const [lista, setLista] = useState<T[]>([]);
  const { config } = useApp();
  const mostrar = useCallback(
    (texto: string, tipo: Tipo = 'info') => {
      const id = Date.now() + Math.random();
      setLista((l) => [...l.slice(-2), { id, texto, tipo }]);
      if (tipo === 'sucesso') vibrar([60, 40, 60], config.aparencia.vibracao);
      if (tipo === 'erro') vibrar([200], config.aparencia.vibracao);
      setTimeout(() => setLista((l) => l.filter((x) => x.id !== id)), config.aparencia.toast_segundos * 1000 + (tipo === 'erro' ? 2000 : 0));
    },
    [config.aparencia.vibracao, config.aparencia.toast_segundos],
  );
  return (
    <C.Provider value={mostrar}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {lista.map((t) => (
          <div key={t.id} className={`toast ${t.tipo}`} data-testid="toast">
            {t.tipo === 'sucesso' ? <IcCheck /> : t.tipo === 'erro' ? <IcAlerta /> : null}
            <span>{t.texto}</span>
          </div>
        ))}
      </div>
    </C.Provider>
  );
}

export const useToast = () => useContext(C);
