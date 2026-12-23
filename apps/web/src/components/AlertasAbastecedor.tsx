import { useMemo, useState } from 'react';
import { formatInteiro } from '@cbh/shared';
import type { ItemQuadro } from '../lib/tipos';
import { useApp } from '../lib/contexto';
import { IcAlerta, IcCheck, IcDescer, IcSubir } from './Icones';

type Nivel = 'bad' | 'conc' | 'warn' | 'info';

interface Grupo {
  id: string;
  nivel: Nivel;
  titulo: string;
  /** rótulo curto do resumo recolhido */
  curto: string;
  dica: string;
  /** vale para todo o movimento (não tem dono), aparece também em "Meus" */
  geral?: boolean;
  testa: (i: ItemQuadro) => boolean;
  detalhe?: (i: ItemQuadro) => string | null;
}

const temFlag = (i: ItemQuadro, f: string) => !!i.flags?.includes(f);

/** Do mais urgente (impede fechar) ao informativo. */
const GRUPOS: Grupo[] = [
  {
    id: 'sem-roleta',
    nivel: 'bad',
    titulo: 'Roleta faltando',
    curto: 'Sem roleta',
    dica: 'O movimento não fecha sem a leitura ou o motivo de não ter lido.',
    testa: (i) => i.situacao !== 'PENDENTE' && !!i.usa_roleta && (i.roleta === null || i.roleta === undefined) && !i.roleta_nao_lida_motivo && !i.a_concluir?.length,
  },
  {
    id: 'concluir',
    nivel: 'conc',
    titulo: 'Para concluir',
    curto: 'Concluir',
    dica: 'Campos que ficaram em branco no lançamento. Toque para completar.',
    testa: (i) => !!i.a_concluir?.length,
  },
  {
    id: 'diario',
    nivel: 'bad',
    titulo: 'Diário obrigatório faltando',
    curto: 'Diário',
    dica: 'Veículos que precisam abastecer todo dia e ainda estão pendentes.',
    geral: true,
    testa: (i) => i.na_lista && i.diario_obrigatorio && i.situacao === 'PENDENTE',
  },
  {
    id: 'roleta-menor',
    nivel: 'bad',
    titulo: 'Roleta menor que a anterior',
    curto: 'Roleta menor',
    dica: 'Confira o visor: pode ter sido erro de digitação.',
    testa: (i) => temFlag(i, 'ROLETA_MENOR'),
    detalhe: (i) => (i.roleta != null && i.ultima_roleta != null ? `${formatInteiro(i.roleta)} (antes ${formatInteiro(i.ultima_roleta)})` : null),
  },
  {
    id: 'salto',
    nivel: 'warn',
    titulo: 'Salto grande na roleta',
    curto: 'Salto',
    dica: 'Diferença acima do normal desde a última leitura.',
    testa: (i) => temFlag(i, 'SALTO_ROLETA'),
    detalhe: (i) => (i.passageiros != null ? `Δ ${formatInteiro(i.passageiros)}` : null),
  },
  {
    id: 'diesel',
    nivel: 'warn',
    titulo: 'Diesel alto',
    curto: 'Diesel alto',
    dica: 'Litros no limite do tanque. Confira se não digitou a mais.',
    testa: (i) => temFlag(i, 'DIESEL_ALTO'),
    detalhe: (i) => (i.diesel_l != null ? `${String(i.diesel_l).replace('.', ',')} L` : null),
  },
  {
    id: 'nao-lida',
    nivel: 'warn',
    titulo: 'Roleta não lida',
    curto: 'Não lida',
    dica: 'Se der para ler agora, corrija o lançamento com a leitura.',
    testa: (i) => temFlag(i, 'ROLETA_NAO_LIDA') || (!!i.roleta_nao_lida_motivo && i.situacao !== 'PENDENTE'),
    detalhe: (i) => i.roleta_nao_lida_motivo ?? null,
  },
];

/**
 * Painel de alertas do movimento para o abastecedor: o que precisa de volta (roleta faltando, concluir, diário)
 * e o que vale conferir (roleta menor, salto, diesel alto, não lida). Tocar no número abre o veículo.
 */
export function AlertasAbastecedor({ itens, usuarioId, aoAbrir }: { itens: ItemQuadro[]; usuarioId: string | null; aoAbrir: (i: ItemQuadro) => void }) {
  const [visao, setVisao] = useState<'meus' | 'todos'>('meus');
  // no celular começa recolhido (resumo em uma linha) para não empurrar o quadro; a escolha fica guardada no aparelho
  const [expandido, setExpandido] = useState<boolean>(() => {
    const salvo = localStorage.getItem('alertas-ab-expandido');
    if (salvo !== null) return salvo === '1';
    return window.matchMedia?.('(min-width: 900px)').matches ?? true;
  });
  const alternar = (v = !expandido) => {
    setExpandido(v);
    localStorage.setItem('alertas-ab-expandido', v ? '1' : '0');
  };
  const meu = (i: ItemQuadro) => !!usuarioId && (i.abastecedor_id === usuarioId || i.ciencia_por === usuarioId);

  // rodízio (ex.: conferir água com a frota dividida pela semana): quem ainda deve hoje, atrasados primeiro
  const { config } = useApp();
  const gruposRodizio = useMemo<Grupo[]>(
    () =>
      config.campos_extras
        .filter((c) => c.ativo && c.frequencia === 'rodizio')
        .map((c) => ({
          id: `rodizio-${c.id}`,
          nivel: 'info' as const,
          titulo: `${c.rotulo}: veículos de hoje`,
          curto: c.rotulo,
          dica: c.rodizio_repescagem !== false ? 'Rodízio: pedido no lançamento destes veículos. Os atrasados não passaram no dia deles.' : 'Rodízio: pedido no lançamento destes veículos.',
          geral: true,
          testa: (i: ItemQuadro) => i.situacao === 'PENDENTE' && !!i.rodizio?.devidos[c.id],
          detalhe: (i: ItemQuadro) => (i.rodizio?.devidos[c.id] === 'atrasado' ? 'atrasado' : null),
        })),
    [config.campos_extras],
  );
  const grupos = useMemo(
    () =>
      [...GRUPOS.slice(0, 3), ...gruposRodizio, ...GRUPOS.slice(3)].map((g) => ({
        g,
        // atrasados primeiro (rodízio)
        todos: itens.filter(g.testa).sort((a, b) => Number(g.detalhe?.(b) === 'atrasado') - Number(g.detalhe?.(a) === 'atrasado')),
      })).map((x) => ({ ...x, meus: x.g.geral ? x.todos : x.todos.filter(meu) })),
    [itens, usuarioId, gruposRodizio], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const lista = grupos.map((x) => ({ g: x.g, itens: visao === 'meus' ? x.meus : x.todos })).filter((x) => x.itens.length);
  const nMeus = grupos.reduce((s, x) => s + x.meus.length, 0);
  const nTodos = grupos.reduce((s, x) => s + x.todos.length, 0);
  const total = visao === 'meus' ? nMeus : nTodos;

  return (
    <section className="card alertas-ab" data-testid="alertas-abastecedor" aria-label="Alertas do movimento">
      <header className="alertas-ab-topo">
        <button type="button" className="alertas-ab-titulo" onClick={() => alternar()} aria-expanded={expandido} data-testid="alertas-alternar">
          {total ? <IcAlerta className="text-warn shrink-0" tamanho={20} /> : <IcCheck className="text-ok shrink-0" tamanho={20} />}
          <h2 className="font-bold">Alertas</h2>
          {total > 0 && <span className="pill pill-warn" data-testid="alertas-total">{total}</span>}
          {expandido ? <IcSubir tamanho={18} className="text-muted" /> : <IcDescer tamanho={18} className="text-muted" />}
        </button>
        <div className="segmentado" role="group" aria-label="Quais alertas">
          <button type="button" aria-pressed={visao === 'meus'} onClick={() => setVisao('meus')} data-testid="alertas-meus">Meus{nMeus ? ` ${nMeus}` : ''}</button>
          <button type="button" aria-pressed={visao === 'todos'} onClick={() => setVisao('todos')} data-testid="alertas-todos">Todos{nTodos ? ` ${nTodos}` : ''}</button>
        </div>
      </header>
      {!expandido ? (
        lista.length > 0 && (
          <div className="alertas-ab-resumo" data-testid="alertas-resumo">
            {lista.map(({ g, itens: its }) => (
              <button key={g.id} type="button" className={`alertas-ab-pilula nivel-${g.nivel}`} onClick={() => alternar(true)}>
                {g.curto} <b className="num">{its.length}</b>
              </button>
            ))}
          </div>
        )
      ) : lista.length === 0 ? (
        <p className="alertas-ab-vazio" data-testid="alertas-vazio">
          {visao === 'meus' ? 'Nada para conferir nos seus lançamentos.' : 'Nada para conferir neste movimento.'}
        </p>
      ) : (
        <ul className="alertas-ab-lista">
          {lista.map(({ g, itens: its }) => (
            <li key={g.id} className={`alertas-ab-grupo nivel-${g.nivel}`} data-testid={`alertas-grupo-${g.id}`}>
              <div className="alertas-ab-cab">
                <span className="font-semibold">{g.titulo}</span>
                <span className="num text-sm text-muted">{its.length}</span>
              </div>
              <p className="text-xs text-muted">{g.dica}</p>
              <div className="alertas-ab-chips">
                {its.map((i) => {
                  const d = g.detalhe?.(i);
                  return (
                    <button key={i.veiculo_id} type="button" className="alertas-ab-chip" onClick={() => aoAbrir(i)} data-testid={`alerta-veiculo-${i.numero_ordem}`} title={i.abastecedor ? `Lançado por ${i.abastecedor}` : undefined}>
                      <b className="num">{i.numero_ordem}</b>
                      {d && <span className="text-xs text-muted">{d}</span>}
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
