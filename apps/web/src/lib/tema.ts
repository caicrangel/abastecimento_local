import type { Aparencia } from '@cbh/shared';

export type TemaAparelho = 'config' | 'auto' | 'claro' | 'escuro';
export type FonteAparelho = 'config' | 'normal' | 'grande' | 'muito_grande';

export const preferencias = {
  tema(): TemaAparelho {
    return (localStorage.getItem('cbh.tema') as TemaAparelho) || 'config';
  },
  setTema(t: TemaAparelho) {
    localStorage.setItem('cbh.tema', t);
    window.dispatchEvent(new Event('cbh-preferencias'));
  },
  /** Menu lateral recolhido neste aparelho (null = segue o padrão do sistema). */
  menuRecolhido(): boolean | null {
    const v = localStorage.getItem('cbh.menu');
    return v === null ? null : v === 'recolhido';
  },
  setMenuRecolhido(r: boolean) {
    localStorage.setItem('cbh.menu', r ? 'recolhido' : 'aberto');
    window.dispatchEvent(new Event('cbh-preferencias'));
  },
  fonte(): FonteAparelho {
    return (localStorage.getItem('cbh.fonte') as FonteAparelho) || 'config';
  },
  setFonte(f: FonteAparelho) {
    localStorage.setItem('cbh.fonte', f);
    window.dispatchEvent(new Event('cbh-preferencias'));
  },
};

function contraste(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum > 0.55 ? '#14110a' : '#ffffff';
}

const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

/** Aplica a aparência configurada (Configurações > Aparência) + preferências do aparelho. */
export function aplicarAparencia(a: Aparencia) {
  const root = document.documentElement;
  const pref = preferencias.tema();
  const tema = pref === 'config' ? a.tema : pref;
  const escuro = tema === 'escuro' || (tema === 'auto' && media?.matches);
  root.dataset.theme = escuro ? 'dark' : 'light';
  root.dataset.densidade = a.densidade;
  root.dataset.cantos = a.cantos;
  root.dataset.animacoes = String(a.animacoes);
  root.style.setProperty('--accent', a.cor_destaque);
  root.style.setProperty('--accent-fg', contraste(a.cor_destaque));
  root.style.setProperty('--ok', a.cor_abastecido);
  root.style.setProperty('--bad', a.cor_nao_abastecido);
  root.style.setProperty('--cols', String(a.quadro_colunas_celular));
  const fonte = preferencias.fonte() === 'config' ? a.escala_fonte : preferencias.fonte();
  root.style.setProperty('--font-scale', fonte === 'muito_grande' ? '1.2' : fonte === 'grande' ? '1.1' : '1');
  const cel = { pequena: ['32px', '46px'], normal: ['36px', '54px'], grande: ['42px', '64px'] }[a.quadro_tamanho_celula];
  root.style.setProperty('--cell-min', cel[0]);
  root.style.setProperty('--cell-desk', cel[1]);
  document.title = a.nome_app;
  // a logo enviada também vira o ícone da aba
  const icone = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icone) {
    const href = a.logo ? urlLogo(a.logo) : '/icone.svg';
    if (icone.getAttribute('href') !== href) {
      icone.href = href;
      icone.type = a.logo ? '' : 'image/svg+xml';
    }
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', escuro ? '#0d1013' : '#f2f3ef');
}

export function aoMudarEsquemaDoSistema(f: () => void) {
  media?.addEventListener('change', f);
  window.addEventListener('cbh-preferencias', f);
  return () => {
    media?.removeEventListener('change', f);
    window.removeEventListener('cbh-preferencias', f);
  };
}

export const urlLogo = (id: string) => `/api/configuracoes/logo/${id}`;

/** Tema que está valendo agora na tela (já resolvido o "automático"). */
export const temaEscuroAgora = () => document.documentElement.dataset.theme === 'dark';
