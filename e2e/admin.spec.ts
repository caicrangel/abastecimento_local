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

test('relatório impresso: folha própria com cabeçalho, período, destaques e tabela', async ({ page }) => {
  await entrar(page, 'admin', 'admin123');
  await page.goto('/relatorios');
  await page.getByTestId('rel-R1').click();
  await expect(page.getByTestId('tabela-relatorio')).toBeVisible();
  const folha = page.getByTestId('folha-impressao');
  await expect(folha).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  await expect(folha).toBeVisible();
  await expect(folha).toContainText('Resumo por movimento');
  await expect(folha).toContainText('Período');
  await expect(folha.locator('.fi-destaque').first()).toContainText('Registros');
  await expect(folha.locator('tfoot')).toContainText('Total');
  // o app em si não sai no papel
  await expect(page.locator('#root')).toBeHidden();
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true }).catch(() => null);
  if (pdf) expect(pdf.byteLength).toBeGreaterThan(5000);
  await page.emulateMedia({ media: 'screen' });
});

/** Cada relatório mostra só os filtros que valem para os dados dele; Inconsistências filtra pelo tipo da ocorrência. */
test('relatórios: filtros de acordo com cada relatório', async ({ page }) => {
  await entrar(page, 'admin', 'admin123');
  await garantirMovimento(page);
  await page.goto('/relatorios');
  await page.getByTestId('rel-R7').click();
  const oc = page.getByTestId('rel-ocorrencia');
  await expect(oc).toBeVisible();
  await expect(oc.locator('option')).toContainText(['Todas', 'Roleta menor que a anterior', 'Salto grande na roleta', 'Roleta não lida']);
  await expect(page.getByText('Tipo de ocorrência')).toBeVisible();
  const resp = page.waitForResponse((r) => r.url().includes('/api/relatorios/R7') && r.url().includes('ocorrencia=ROLETA_NAO_LIDA'));
  await oc.selectOption('ROLETA_NAO_LIDA');
  await resp;
  expect(await page.getByTestId('exportar-xlsx').getAttribute('href')).toContain('ocorrencia=ROLETA_NAO_LIDA');

  await page.getByTestId('rel-R3').click();
  await expect(page.getByTestId('rel-ocorrencia')).toHaveCount(0);
  await expect(page.getByTestId('rel-motivo')).toBeVisible();
  await expect(page.locator('label', { has: page.getByTestId('rel-usuario') })).toContainText('Marcado por');
  expect(await page.getByTestId('exportar-xlsx').getAttribute('href')).not.toContain('ocorrencia=');

  await page.getByTestId('rel-R6').click();
  await expect(page.getByTestId('rel-situacao')).toBeVisible();
  await expect(page.getByTestId('rel-usuario')).toHaveCount(0);

  await page.getByTestId('rel-R8').click();
  await expect(page.getByTestId('rel-tipo').locator('option')).toHaveCount(3);
});
