import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test as base, type Browser, type Page } from '@playwright/test';

/** Página que falha o teste se houver erro de JavaScript ou bloqueio de CSP. */
export const test = base.extend<{ erros: string[] }>({
  erros: [
    async ({ page }, use) => {
      const erros: string[] = [];
      page.on('pageerror', (e) => erros.push(`JS: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) erros.push(`CSP: ${m.text()}`);
      });
      await use(erros);
      expect(erros, 'console limpo').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Foto de teste (o celular comprime para JPEG antes de enviar). */
export const FOTO = readFileSync(join(__dirname, 'bomba.jpg'));

export async function entrar(page: Page, login: string, senha = '123456') {
  await page.goto('/');
  await page.fill('#login', login);
  await page.fill('#senha', senha);
  await page.keyboard.press('Enter');
  await expect(page.locator('#login')).toHaveCount(0);
}

export async function novaSessao(browser: Browser, login: string, senha = '123456', opts = {}) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  await entrar(page, login, senha);
  return page;
}

interface Pend { veiculo_id: string; numero_ordem: string; tipo: string; usa_roleta: boolean; usa_arla: boolean; tanque_diesel_l: number; ultima_roleta: number | null }

/** Abre o movimento se ainda não houver um aberto (pelo Painel do abastecedor; pela API para o admin). */
export async function garantirMovimento(page: Page) {
  const atual = await (await page.request.get('/api/movimentos/atual')).json();
  if (atual.pode_abrir) {
    const r = await page.request.post('/api/movimentos/abrir', { data: {} });
    if (r.ok()) return;
  }
  await page.goto('/');
  const abrir = page.getByTestId('btn-abrir');
  const quadro = page.getByTestId('quadro');
  await expect(abrir.or(quadro).first()).toBeVisible();
  if (await abrir.isVisible()) {
    await abrir.click();
    await page.getByTestId('confirmar-abrir').click();
    await expect(page.getByTestId('btn-abrir')).toHaveCount(0);
  }
}

/** Veículos pendentes (ônibus com roleta), pela API, para escolher alvos dos testes. */
export async function pendentes(page: Page, n: number, pular = 0): Promise<Pend[]> {
  const r = await page.request.get('/api/lancamento/pendentes');
  expect(r.ok()).toBeTruthy();
  const lista = ((await r.json()).veiculos as Pend[]).filter((v) => v.tipo === 'ONIBUS' && v.usa_roleta);
  expect(lista.length).toBeGreaterThanOrEqual(n + pular);
  // embaralha para que projetos diferentes (pixel/iphone) não disputem os mesmos números
  return lista.sort(() => Math.random() - 0.5).slice(pular, pular + n);
}

/** Preenche o formulário de lançamento com o veículo já escolhido e salva. */
export async function preencherESalvar(page: Page, v: Pend) {
  await expect(page.getByTestId('veiculo-escolhido')).toContainText(v.numero_ordem);
  await page.getByTestId('campo-roleta').fill(String((v.ultima_roleta ?? 100000) + 420));
  await page.getByTestId('input-foto').setInputFiles({ name: 'bomba.jpg', mimeType: 'image/jpeg', buffer: FOTO });
  await expect(page.getByTestId('previa-foto')).toBeVisible();
  if (v.usa_arla) await page.getByTestId('campo-arla').fill('20');
  await page.getByTestId('campo-diesel').fill(String(Math.round(v.tanque_diesel_l * 0.5)).replace('.', ','));
  await page.getByTestId('btn-salvar').click();
  const confirmar = page.getByTestId('btn-confirmar');
  if (await confirmar.isVisible().catch(() => false)) await confirmar.click();
  else {
    await page.waitForTimeout(300);
    if (await confirmar.isVisible()) await confirmar.click();
  }
}

export const celula = (page: Page, numero: string) => page.locator(`[data-numero="${numero}"]`);
