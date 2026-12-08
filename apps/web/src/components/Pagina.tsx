import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { IcVoltar } from './Icones';

/** Cabeçalho padrão de página: título, subtítulo, ações à direita (abaixo no celular) e link de voltar opcional. */
export function CabecalhoPagina({
  titulo,
  sub,
  acoes,
  voltar,
  extra,
  testid,
}: {
  titulo: ReactNode;
  sub?: ReactNode;
  acoes?: ReactNode;
  voltar?: { to?: string; onClick?: () => void; rotulo: string; testid?: string };
  extra?: ReactNode;
  testid?: string;
}) {
  return (
    <header className="pagina-cab" data-testid={testid}>
      <div className="titulo-bloco">
        {voltar &&
          (voltar.to ? (
            <Link to={voltar.to} className="voltar" data-testid={voltar.testid}>
              <IcVoltar tamanho={18} /> {voltar.rotulo}
            </Link>
          ) : (
            <button type="button" onClick={voltar.onClick} className="voltar" data-testid={voltar.testid}>
              <IcVoltar tamanho={18} /> {voltar.rotulo}
            </button>
          ))}
        <h1 className="pagina-titulo">{titulo}</h1>
        {sub && <div className="pagina-sub">{sub}</div>}
      </div>
      {acoes && <div className="pagina-acoes">{acoes}</div>}
      {extra}
    </header>
  );
}

/** Título de seção (frase normal, sem caixa alta) com complemento à direita. */
export function TituloSecao({ titulo, aside, faixa, id }: { titulo: ReactNode; aside?: ReactNode; faixa?: boolean; id?: string }) {
  return (
    <div className={`secao-cab${faixa ? ' faixa' : ''}`}>
      <h2 className="secao-titulo" id={id}>{titulo}</h2>
      {aside && <div className="secao-aside">{aside}</div>}
    </div>
  );
}
