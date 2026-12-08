import { entrar, expect, FOTO, test } from './apoio';

/** Computador: logo enviada em Aparência, menu lateral recolhível e botão de tema no menu. */
test('logo: enviar, salvar e aparecer no menu e na tela de entrada', async ({ page, browser }) => {
  await entrar(page, 'admin', 'admin123');
  await page.goto('/configuracoes/aparencia');
  try {
    await page.getByTestId('input-logo').setInputFiles({ name: 'logo.jpg', mimeType: 'image/jpeg', buffer: FOTO });
    // prévia: já aparece no menu antes de salvar
    await expect(page.getByTestId('menu-lateral').getByTestId('logo-app')).toBeVisible();
    await page.getByTestId('salvar-config').click();
    await expect(page.getByTestId('toast').last()).toContainText('salvas');

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const login = await ctx.newPage();
    await login.goto('/login');
    await expect(login.getByTestId('login-logo').getByTestId('logo-app')).toBeVisible();
    await expect(login.locator('link[rel="icon"]')).toHaveAttribute('href', /\/api\/configuracoes\/logo\//);
    await ctx.close();
  } finally {
    await page.request.post('/api/configuracoes/restaurar', { data: { chaves: ['aparencia'] } });
  }
});

test('menu lateral recolhe (fica salvo no aparelho) e alterna o tema', async ({ page }) => {
  await entrar(page, 'admin', 'admin123');
  const menu = page.getByTestId('menu-lateral');
  await expect(menu).toHaveAttribute('data-recolhido', 'false');
  await expect(menu.getByText('Relatórios')).toBeVisible();
  await page.getByTestId('recolher-menu').click();
  await expect(menu).toHaveAttribute('data-recolhido', 'true');
  await expect(menu.getByRole('link', { name: 'Relatórios' })).toBeVisible();
  await expect.poll(async () => (await menu.boundingBox())!.width).toBeLessThan(100);
  await page.reload();
  await expect(page.getByTestId('menu-lateral')).toHaveAttribute('data-recolhido', 'true');
  await page.getByRole('button', { name: 'Abrir menu' }).click();
  await expect(page.getByTestId('menu-lateral')).toHaveAttribute('data-recolhido', 'false');

  const antes = await page.locator('html').getAttribute('data-theme');
  await page.getByTestId('alternar-tema').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', antes === 'dark' ? 'light' : 'dark');
  await page.getByTestId('alternar-tema').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', antes!);
});
