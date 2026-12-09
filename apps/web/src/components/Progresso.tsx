import type { ResumoQuadro } from '../lib/tipos';

export function Progresso({ r, compacto }: { r: Pick<ResumoQuadro, 'total' | 'abastecidos' | 'nao_abastecidos' | 'pendentes' | 'a_concluir'>; compacto?: boolean }) {
  const pct = (n: number) => (r.total ? (n / r.total) * 100 : 0);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <p className={compacto ? 'text-lg font-bold' : 'text-2xl font-bold'} data-testid="progresso-texto">
          <span className="num text-[1.35em]">{r.abastecidos}</span> de <span className="num text-[1.35em]">{r.total}</span> abastecidos
        </p>
        {!!r.a_concluir && <span className="pill pill-conc" data-testid="progresso-concluir">falta concluir {r.a_concluir} lançamento{r.a_concluir > 1 ? 's' : ''}</span>}
        {r.nao_abastecidos > 0 && <span className="pill pill-bad">{r.nao_abastecidos} não abastecido{r.nao_abastecidos > 1 ? 's' : ''}</span>}
      </div>
      <div className="barra mt-2" role="progressbar" aria-valuemin={0} aria-valuemax={r.total} aria-valuenow={r.abastecidos} aria-label="Progresso do movimento">
        <div className="ok" style={{ width: `${pct(r.abastecidos)}%` }} />
        <div className="bad" style={{ width: `${pct(r.nao_abastecidos)}%` }} />
      </div>
    </div>
  );
}
