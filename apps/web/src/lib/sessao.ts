/**
 * Sessão no aparelho: sair de verdade (sem nada do usuário anterior na memória),
 * avisar as outras abas e não deixar o "voltar" do navegador mostrar telas de quem saiu.
 */
const canal: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('cbh-sessao') : null;

/** Troca a página inteira pela tela de login (descarta cache, telas e dados da memória). */
export function irParaLogin() {
  try {
    sessionStorage.clear();
  } catch {
    /* modo privado */
  }
  // replace: a página atual sai do histórico
  window.location.replace('/login');
}

export async function sair() {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);
  canal?.postMessage('saiu');
  irParaLogin();
}

/** Depois de entrar: as outras abas abertas recarregam com o usuário novo. */
export function avisarEntrada() {
  canal?.postMessage('entrou');
}

let vigiando = false;
export function vigiarSessao() {
  if (vigiando) return;
  vigiando = true;
  canal?.addEventListener('message', (e) => {
    if (e.data === 'saiu') irParaLogin();
    if (e.data === 'entrou') window.location.reload();
  });
  // página restaurada do cache do navegador (botão voltar): recarrega para conferir a sessão no servidor
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) window.location.reload();
  });
}
