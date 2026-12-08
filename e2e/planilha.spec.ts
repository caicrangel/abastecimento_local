import ExcelJS from 'exceljs';
import { entrar, expect, test } from './apoio';

test('admin: baixa a planilha modelo, preenche e importa na hora', async ({ page }) => {
  await entrar(page, 'admin', 'admin123');
  await page.goto('/cadastros/veiculos');
  await page.getByTestId('importar-planilha').click();
  const href = await page.getByTestId('baixar-modelo').getAttribute('href');
  const modelo = await page.request.get(href!);
  expect(modelo.ok()).toBeTruthy();

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await modelo.body()) as unknown as ArrayBuffer);
  const ws = wb.getWorksheet('Veículos')!;
  const base = 70000 + Math.floor(Math.random() * 9000);
  ws.addRow([String(base), 'Ônibus', '', 'Teste E2E', 300, 40]);
  ws.addRow([String(base + 1), 'Apoio', '', 'Socorro E2E', 150]);
  ws.addRow([String(base + 2), 'Carro', '', '', 100]);
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());

  await page.getByTestId('arquivo-planilha').setInputFiles({ name: 'frota.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  const res = page.getByTestId('resultado-importacao');
  await expect(res).toContainText('2 cadastrado(s)');
  await expect(res).toContainText('1 com erro');
  await expect(res).toContainText('tipo inválido');
  await res.getByRole('button', { name: 'Concluir' }).click();
  for (const n of [base, base + 1]) {
    await page.getByPlaceholder('Buscar nº, placa ou modelo').fill(String(n));
    await expect(page.locator('table.tabela tbody tr').filter({ hasText: String(n) })).toHaveCount(1);
  }
  await page.getByPlaceholder('Buscar nº, placa ou modelo').fill(String(base + 2));
  await expect(page.locator('table.tabela tbody tr').filter({ hasText: String(base + 2) })).toHaveCount(0);
});
