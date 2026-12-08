import type { Page } from '@playwright/test';
import { entrar, expect, garantirMovimento, novaSessao, test } from './apoio';

/** linhas da lista de movimentos: tabela no computador, cartões no celular */
const linhas = (p: Page) => p.locator('[data-testid="linha-movimento"]:visible, [data-testid="cartao-movimento"]:visible');

test('admin: Movimentos em lista com filtros; menu sem Lançar', async ({ browser }) => {
  const page = await novaSessao(browser, 'admin', 'admin123', { viewport: { width: 1440, height: 900 } });
  await garantirMovimento(page);
  const menu = page.getByRole('navigation', { name: 'Menu principal' });
  await expect(menu.getByRole('link', { name: 'Movimentos' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Lançar' })).toHaveCount(0);

  await page.goto('/movimento');
  await expect(linhas(page).first()).toBeVisible();
  const todas = await linhas(page).count();
  expect(todas).toBeGreaterThan(1);
  // só os abertos
  await page.getByTestId('filtro-status').selectOption('ABERTO');
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText('Aberto');
  // abre o detalhe e volta
  await linhas(page).click();
  await expect(page).toHaveURL(/\/movimento\?id=/);
  await expect(page.getByTestId('admin-fechar')).toBeVisible();
  await page.getByTestId('voltar-movimentos').click();
  await expect(linhas(page).first()).toBeVisible();
  // período sem movimentos
  await page.getByTestId('filtro-status').selectOption('');
  await page.getByTestId('filtro-de').fill('2020-01-01T17:00');
  await page.getByTestId('filtro-ate').fill('2020-01-31T05:00');
  await expect(page.getByTestId('lista-vazia')).toBeVisible();
  // janela de data e hora que pega só o movimento aberto agora
  const atual = await (await page.request.get('/api/movimentos/atual')).json();
  const ab = new Date(atual.movimento.aberto_em);
  const loc = (d: Date) => new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 16); // São Paulo (UTC-3)
  await page.getByTestId('filtro-de').fill(loc(new Date(ab.getTime() - 60_000)));
  await page.getByTestId('filtro-ate').fill(loc(new Date(ab.getTime() + 3600_000)));
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText('Aberto');
  await page.context().close();
});

test('conferente: só consulta movimentos e relatórios, sem nenhuma ação', async ({ page }) => {
  await entrar(page, 'carla');
  await expect(page).toHaveURL(/\/movimento$/);
  const nav = page.getByRole('navigation').first();
  await expect(page.getByRole('link', { name: /Relatórios/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Painel|Lançar|Cadastros|Configurações/ })).toHaveCount(0);
  expect(nav).toBeTruthy();

  await expect(linhas(page).first()).toBeVisible();
  await expect(page.getByTestId('admin-abrir')).toHaveCount(0);
  await linhas(page).first().click();
  await expect(page.getByTestId('voltar-movimentos')).toBeVisible();
  await expect(page.getByTestId('admin-fechar')).toHaveCount(0);
  await expect(page.getByTestId('admin-reabrir')).toHaveCount(0);
  await expect(page.getByTestId('admin-excluir')).toHaveCount(0);
  await expect(page.getByTestId('exportar-movimento')).toBeVisible();

  // rotas de outros perfis voltam para Movimentos
  await page.goto('/cadastros');
  await expect(page).toHaveURL(/\/movimento$/);
  await page.goto('/lancar');
  await expect(page).toHaveURL(/\/movimento$/);
  // relatórios abrem e exportam
  await page.goto('/relatorios');
  await expect(page.getByTestId('tabela-relatorio')).toBeVisible();
  const xlsx = await page.request.get((await page.getByTestId('exportar-xlsx').getAttribute('href')) as string);
  expect(xlsx.ok()).toBeTruthy();
  // a API recusa qualquer alteração
  expect((await page.request.post('/api/movimentos/abrir')).status()).toBe(403);
  const atual = await (await page.request.get('/api/movimentos/atual')).json();
  if (atual.movimento) expect((await page.request.post(`/api/movimentos/${atual.movimento.id}/fechar`)).status()).toBe(403);
});

test('admin cadastra um conferente', async ({ browser }) => {
  const page = await novaSessao(browser, 'admin', 'admin123');
  await garantirMovimento(page);
  const r = await page.request.post('/api/usuarios', { data: { nome: 'Conferente Teste', login: `conf${Date.now() % 100000}`, perfil: 'CONFERENTE', senha: 'senha-123' } });
  expect(r.ok(), await r.text()).toBeTruthy();
  expect((await r.json()).perfil).toBe('CONFERENTE');
  await page.context().close();
});
