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

test('admin: exclui um movimento com justificativa e confirmação da data', async ({ page }) => {
  await entrar(page, 'admin', 'admin123');
  const lista = (await (await page.request.get('/api/movimentos')).json()) as { id: string; data_referencia: string; status: string }[];
  const alvo = lista.filter((m) => m.status === 'FECHADO').at(-1)!; // o mais antigo
  const [, mes, d] = alvo.data_referencia.split('-');
  await page.goto(`/movimento?id=${alvo.id}`);
  await page.getByTestId('admin-excluir').click();
  const conf = page.getByTestId('confirmar-excluir');
  await page.getByTestId('just-excluir').fill('Movimento de teste');
  await expect(conf).toBeDisabled();
  await page.getByTestId('conf-excluir').fill(`${d}/${mes}`);
  await expect(conf).toBeEnabled();
  await conf.click();
  await expect(page.getByTestId('toast').last()).toContainText('excluído');
  const depois = (await (await page.request.get('/api/movimentos')).json()) as { id: string }[];
  expect(depois.some((m) => m.id === alvo.id)).toBe(false);
});
