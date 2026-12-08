import { createPortal } from 'react-dom';
import { formatDataBR, formatDataHoraBR } from '@cbh/shared';
import { useApp } from '../lib/contexto';

export interface ColunaRel { campo: string; titulo: string; tipo: string }
export interface RelImpressao { codigo: string; titulo: string; colunas: ColunaRel[]; linhas: Record<string, unknown>[]; totais?: Record<string, unknown> }

const NUMERICO = ['decimal', 'inteiro', 'pct'];

interface Props {
  r: RelImpressao;
  nome: string;
  descricao: string;
  /** "08/12/2026 a 14/12/2026" (ou o texto que vale para relatórios sem período) */
  periodo: string;
  filtros: [string, string][];
  fmt: (v: unknown, tipo: string) => string;
}

/**
 * Folha de impressão / PDF dos relatórios. Fica fora da tela (só aparece ao imprimir):
 * cabeçalho com empresa, título, período e filtros; quadro de totais; tabela com o cabeçalho
 * repetido em cada página; rodapé numerado. Muitas colunas → página deitada e letra menor.
 */
export function ImpressaoRelatorio({ r, nome, descricao, periodo, filtros, fmt }: Props) {
  const { config, usuario } = useApp();
  const n = r.colunas.length;
  const deitada = n > 7;
  const fonte = n > 16 ? 6.5 : n > 12 ? 7.5 : n > 8 ? 8.5 : 9.5;
  const gerado = formatDataHoraBR(new Date().toISOString());
  const empresa = config.aparencia.empresa || config.aparencia.nome_app;

  // totais em destaque: os do relatório; sem eles, a soma dos litros e a contagem por situação
  const destaques: [string, string][] = [['Registros', String(r.linhas.length)]];
  if (r.totais) {
    for (const c of r.colunas) {
      const v = r.totais[c.campo];
      if (NUMERICO.includes(c.tipo) && v !== null && v !== undefined && v !== '') destaques.push([c.titulo, fmt(v, c.tipo)]);
    }
  } else if (r.linhas.length) {
    // litros e passageiros somam; capacidade de tanque, roleta e afins não
    for (const c of r.colunas.filter((x) => (x.tipo === 'decimal' && !/tanque/i.test(x.campo)) || x.campo === 'passageiros')) {
      const soma = r.linhas.reduce((t, l) => t + (Number(l[c.campo]) || 0), 0);
      destaques.push([c.titulo, fmt(soma, c.tipo)]);
    }
    const sit = r.colunas.find((x) => x.campo === 'situacao');
    if (sit) {
      const cont = new Map<string, number>();
      for (const l of r.linhas) cont.set(String(l.situacao ?? '—'), (cont.get(String(l.situacao ?? '—')) ?? 0) + 1);
      if (cont.size > 1) for (const [k, v] of [...cont].sort((a, b) => b[1] - a[1])) destaques.push([k, String(v)]);
    }
  }

  const celula = (l: Record<string, unknown>, c: ColunaRel) => {
    const v = l[c.campo];
    if (c.tipo === 'link') return v ? 'sim' : '—';
    // data e hora curtas no papel: "02/12 22:32"
    if (c.tipo === 'datahora' && v) {
      const t = fmt(v, c.tipo);
      return t.replace(/^(\d{2}\/\d{2})\/\d{4},?\s*/, '$1 ');
    }
    return fmt(v, c.tipo);
  };
  const classe = (l: Record<string, unknown>, c: ColunaRel) => {
    const v = String(l[c.campo] ?? '');
    const k = [NUMERICO.includes(c.tipo) ? 'fi-n' : '', ['data', 'datahora', 'hora'].includes(c.tipo) ? 'fi-nw' : ''];
    if (c.campo === 'situacao' || c.campo === 'nivel' || c.campo === 'status') {
      if (/^NÃO|Crític|CRÍTIC/i.test(v)) k.push('fi-perigo');
      else if (/Aten|Alert/i.test(v)) k.push('fi-alerta');
    }
    return k.join(' ');
  };

  return createPortal(
    <div className="folha-impressao" data-testid="folha-impressao" style={{ ['--fonte-tabela' as string]: `${fonte}pt` }}>
      {/* orientação e rodapé da página (Chrome / Edge imprimem as margens com o número da página) */}
      <style>{`
        @page {
          size: A4 ${deitada ? 'landscape' : 'portrait'};
          margin: 12mm 10mm 14mm;
          @bottom-left { content: "${esc(empresa)} · ${esc(r.codigo)} ${esc(nome)}"; font: 7.5pt system-ui, sans-serif; color: #6b7280; }
          @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 7.5pt system-ui, sans-serif; color: #6b7280; }
        }
      `}</style>
      <table className="fi-tabela">
        <thead>
          <tr>
            <td colSpan={n} className="fi-cab-celula">
              <header className="fi-cab">
                <img src="/icone.svg" alt="" className="fi-logo" />
                <div className="fi-cab-texto">
                  <div className="fi-empresa">{empresa}</div>
                  <div className="fi-titulo"><span className="fi-codigo">{r.codigo}</span>{nome}</div>
                  <div className="fi-desc">{descricao}</div>
                </div>
                <div className="fi-cab-dir">
                  <div><b>Período</b> {periodo}</div>
                  <div><b>Emitido</b> {gerado}{usuario ? ` · ${usuario.nome}` : ''}</div>
                </div>
              </header>
            </td>
          </tr>
          <tr>
            {r.colunas.map((c) => (
              <th key={c.campo} className={NUMERICO.includes(c.tipo) ? 'fi-n' : ''}>{c.titulo}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="fi-sem-borda">
            <td colSpan={n}>
              {filtros.length > 0 && (
                <div className="fi-filtros">
                  {filtros.map(([k, v]) => <span key={k} className="fi-filtro"><b>{k}:</b> {v}</span>)}
                </div>
              )}
              <div className="fi-destaques">
                {destaques.slice(0, 7).map(([k, v]) => (
                  <div key={k} className="fi-destaque">
                    <div className="fi-destaque-v">{v}</div>
                    <div className="fi-destaque-k">{k}</div>
                  </div>
                ))}
              </div>
            </td>
          </tr>
          {r.linhas.map((l, i) => (
            <tr key={i}>
              {r.colunas.map((c) => (
                <td key={c.campo} className={classe(l, c)}>{celula(l, c)}</td>
              ))}
            </tr>
          ))}
          {!r.linhas.length && (
            <tr><td colSpan={n} className="fi-vazio">Sem dados no período.</td></tr>
          )}
        </tbody>
        {r.totais && r.linhas.length > 0 && (
          <tfoot>
            <tr className="fi-total">
              {r.colunas.map((c, i) => {
                const v = r.totais![c.campo];
                const txt = v === undefined || v === null || v === '' ? (i === 0 ? 'Total' : '') : c.tipo === 'data' ? String(v) : fmt(v, c.tipo);
                return <td key={c.campo} className={NUMERICO.includes(c.tipo) ? 'fi-n' : ''}>{txt}</td>;
              })}
            </tr>
          </tfoot>
        )}
      </table>
      <p className="fi-rodape">
        {config.aparencia.nome_app} · {empresa} · relatório gerado em {gerado}. Valores conforme os lançamentos registrados no sistema até o momento da emissão.
      </p>
    </div>,
    document.body,
  );
}

/** texto seguro dentro de content: "..." do CSS */
function esc(s: string) {
  return s.replace(/[\\"]/g, '').replace(/[\r\n]/g, ' ');
}

export const textoPeriodo = (de: string, ate: string) => (de === ate ? formatDataBR(de, true) : `${formatDataBR(de, true)} a ${formatDataBR(ate, true)}`);
