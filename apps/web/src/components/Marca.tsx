import { useApp } from '../lib/contexto';
import { urlLogo } from '../lib/tema';

/** Logo do sistema: a enviada em Configurações > Aparência, ou o ícone padrão. */
export function Logo({ className = '' }: { className?: string }) {
  const { config } = useApp();
  const a = config.aparencia;
  return a.logo ? (
    <img src={urlLogo(a.logo)} alt={a.nome_app} className={`object-contain ${className}`} data-testid="logo-app" />
  ) : (
    <img src="/icone.svg" alt="" className={className} />
  );
}

export function useTemLogo() {
  return !!useApp().config.aparencia.logo;
}
