import { entrar, expect, garantirMovimento, test } from './apoio';

test('admin: menu lateral no computador, relatórios exportam XLSX e CSV', async ({ page }) => {
  await entrar(page, 'admin', 'admin123');
  await garantirMovimento(page);
  const vp = page.viewportSize()!;
  if (vp.width >= 900) {
    await expect(page.locator('.nav-inferior')).toBeHidden();
    await expect(page.getByRole('link', { name: 'Configurações' }).first()).toBeVisible();
  }
  await page.goto('/relatorios');
  await expect(page.getByTestId('tabela-relatorio')).toBeVisible();
  const xlsx = await page.request.get(await page.getByTestId('exportar-xlsx').getAttribute('href') as string);
  expect(xlsx.ok()).toBeTruthy();
  expect(xlsx.headers()['content-type']).toContain('spreadsheetml');
  const csv = await page.request.get(await page.getByTestId('exportar-csv').getAttribute('href') as string);
  expect(csv.ok()).toBeTruthy();
  expect(await csv.text()).toContain(';');
});

test('admin: fechar com pendentes é recusado e mostra a lista', async ({ page }) => {
  await entrar(page, 'admin', 'admin123');
  await garantirMovimento(page);
  const atual = await (await page.request.get('/api/movimentos/atual')).json();
  const resp = await page.request.post(`/api/movimentos/${atual.movimento.id}/fechar`, { data: {} });
  expect(resp.status()).toBe(409);
  const corpo = await resp.json();
  expect(JSON.stringify(corpo)).toMatch(/pendente|falta/i);
});
