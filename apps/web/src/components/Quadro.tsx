import { useEffect, useRef, useState } from 'react';
import type { ItemQuadro } from '../lib/tipos';
import { useApp } from '../lib/contexto';
import { vibrar } from '../lib/dados';

interface Props {
  itens: ItemQuadro[];
  compacto?: boolean;
  desabilitado?: boolean;
  /** modo seleção múltipla (só células cinza) */
  selecionando?: boolean;
  selecionados?: Set<string>;
  aoTocar?: (i: ItemQuadro) => void;
  /** segurar ~500 ms numa célula cinza: entra no modo seleção já com ela marcada */
  aoSegurar?: (i: ItemQuadro) => void;
  aoAlternar?: (i: ItemQuadro) => void;
  destacar?: string | null;
}

const LONG_PRESS_MS = 500;

export function Quadro({ itens, compacto, desabilitado, selecionando, selecionados, aoTocar, aoSegurar, aoAlternar, destacar }: Props) {
  const { config } = useApp();
  const timer = useRef<number | null>(null);
  const inicio = useRef<{ x: number; y: number } | null>(null);
  /** id do número que acabou de ser segurado: ignora só o clique que vem DELE (não bloqueia por tempo) */
  const ignorarClique = useRef<string | null>(null);
  const anterior = useRef<Map<string, string>>(new Map());
  const [pulsos, setPulsos] = useState<Set<string>>(new Set());

  // animação curta quando uma célula fica verde (inclusive por atualização automática)
  useEffect(() => {
    const novos = new Set<string>();
    for (const i of itens) {
      const ant = anterior.current.get(i.veiculo_id);
      if (ant && ant !== 'ABASTECIDO' && i.situacao === 'ABASTECIDO') novos.add(i.veiculo_id);
    }
    if (destacar) novos.add(destacar);
    anterior.current = new Map(itens.map((i) => [i.veiculo_id, i.situacao]));
    if (novos.size) {
      setPulsos(novos);
      const t = setTimeout(() => setPulsos(new Set()), 1000);
      return () => clearTimeout(t);
    }
  }, [itens, destacar]);

  const cancelar = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    inicio.current = null;
  };

  const aoPressionar = (e: React.PointerEvent, i: ItemQuadro) => {
    if (desabilitado || !aoSegurar || i.situacao !== 'PENDENTE' || selecionando) return;
    inicio.current = { x: e.clientX, y: e.clientY };
    timer.current = window.setTimeout(() => {
      timer.current = null;
      ignorarClique.current = i.veiculo_id;
      vibrar(30, config.aparencia.vibracao);
      aoSegurar(i);
    }, LONG_PRESS_MS);
  };

  const aoMover = (e: React.PointerEvent) => {
    if (!inicio.current) return;
    if (Math.abs(e.clientX - inicio.current.x) > 10 || Math.abs(e.clientY - inicio.current.y) > 10) cancelar();
  };

  const aoClicar = (i: ItemQuadro) => {
    if (ignorarClique.current === i.veiculo_id) {
      ignorarClique.current = null;
      return;
    }
    ignorarClique.current = null;
    if (desabilitado) return;
    if (selecionando) {
      if (i.situacao === 'PENDENTE') aoAlternar?.(i);
      return;
    }
    aoTocar?.(i);
  };

  return (
    <div className={`quadro ${compacto ? 'compacto' : ''} ${selecionando ? 'selecionando' : ''}`} data-testid="quadro" role="grid" aria-label="Quadro da frota">
      {itens.map((i) => {
        const concluir = i.situacao === 'ABASTECIDO' && !!i.a_concluir?.length;
        const conferir = i.situacao === 'ABASTECIDO' && !!i.rodizio?.aguardando?.length;
        const cls = conferir && !concluir ? 'conf' : concluir ? 'conc' : i.situacao === 'ABASTECIDO' ? 'ok' : i.situacao === 'NAO_ABASTECIDO' ? 'bad' : '';
        const sel = selecionados?.has(i.veiculo_id);
        const titulo = `${i.numero_ordem} — ${concluir ? 'falta concluir o lançamento' : conferir ? 'abastecido, falta conferir' : i.situacao === 'ABASTECIDO' ? 'abastecido' : i.situacao === 'NAO_ABASTECIDO' ? 'NÃO ABASTECIDO' : 'falta'}${i.diario_obrigatorio ? ' (abastecimento diário obrigatório)' : ''}`;
        return (
          <button
            key={i.veiculo_id}
            type="button"
            role="gridcell"
            className={`celula ${cls} ${i.rotulo_completo ? 'pequeno' : ''} ${!i.na_lista ? 'fora' : ''} ${sel ? 'sel' : ''} ${pulsos.has(i.veiculo_id) ? 'pulso' : ''}`}
            data-situacao={i.situacao}
            data-concluir={concluir || undefined}
            data-conferir={conferir || undefined}
            data-numero={i.numero_ordem}
            aria-pressed={selecionando ? !!sel : undefined}
            aria-label={titulo}
            title={titulo}
            disabled={desabilitado || (selecionando && i.situacao !== 'PENDENTE')}
            onPointerDown={(e) => aoPressionar(e, i)}
            onPointerMove={aoMover}
            onPointerUp={cancelar}
            onPointerLeave={cancelar}
            onPointerCancel={cancelar}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => aoClicar(i)}
          >
            {i.rotulo}
            {i.diario_obrigatorio && config.aparencia.quadro_mostrar_ponto_diario && <span className="ponto" />}
          </button>
        );
      })}
    </div>
  );
}

export function LegendaQuadro() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
      <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3.5 h-3.5 rounded-sm bg-ok" /> abastecido</span>
      <span className="inline-flex items-center gap-1.5" data-testid="legenda-concluir"><span className="inline-block w-3.5 h-3.5 rounded-sm bg-conc" /> falta concluir o lançamento</span>
      <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3.5 h-3.5 rounded-sm border-2 border-[var(--pending-border)]" /> falta</span>
      <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3.5 h-3.5 rounded-sm bg-bad" /> não abastecido</span>
      <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2 h-2 rounded-full bg-bad" /> diário obrigatório</span>
    </div>
  );
}
