import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IcX } from './Icones';

interface Props {
  aberto: boolean;
  aoFechar: () => void;
  titulo?: ReactNode;
  children: ReactNode;
  largo?: boolean;
  rodape?: ReactNode;
  id?: string;
}

/** Folha (bottom sheet) no celular; diálogo centralizado no tablet/computador. */
export function Sheet({ aberto, aoFechar, titulo, children, largo, rodape, id }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    window.addEventListener('keydown', tecla);
    const anterior = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', tecla);
      document.body.style.overflow = '';
      anterior?.focus?.();
    };
  }, [aberto, aoFechar]);
  if (!aberto) return null;
  return createPortal(
    <div className="sheet-fundo" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id ? `${id}-titulo` : undefined} className={`sheet ${largo ? 'largo' : ''}`} data-testid={id}>
        <div className="alca" />
        {titulo && (
          <div className="flex items-start justify-between gap-3 mb-3">
            <h2 id={id ? `${id}-titulo` : undefined} className="text-xl font-bold leading-tight">{titulo}</h2>
            <button className="btn btn-ghost btn-sm !min-h-10 !px-2 -mr-1" onClick={aoFechar} aria-label="Fechar">
              <IcX />
            </button>
          </div>
        )}
        {children}
        {rodape && <div className="mt-4 flex flex-col gap-2">{rodape}</div>}
      </div>
    </div>,
    document.body,
  );
}
