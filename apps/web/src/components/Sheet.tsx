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
  // a função de fechar muda a cada render do pai: guardada num ref para o efeito abaixo
  // rodar só ao abrir/fechar (senão o foco voltava para a janela a cada tecla digitada)
  const fecharRef = useRef(aoFechar);
  fecharRef.current = aoFechar;
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') fecharRef.current();
      // Tab fica dentro da janela
      if (e.key === 'Tab' && ref.current) {
        const foc = ref.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
        if (!foc.length) return;
        const prim = foc[0];
        const ult = foc[foc.length - 1];
        if (e.shiftKey && document.activeElement === prim) { e.preventDefault(); ult.focus(); }
        else if (!e.shiftKey && document.activeElement === ult) { e.preventDefault(); prim.focus(); }
      }
    };
    window.addEventListener('keydown', tecla);
    const anterior = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', tecla);
      document.body.style.overflow = '';
      anterior?.focus?.();
    };
  }, [aberto]);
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
