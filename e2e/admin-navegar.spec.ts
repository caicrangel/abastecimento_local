import { randomUUID } from 'node:crypto';
import { entrar, expect, FOTO, garantirMovimento, novaSessao, pendentes, test } from './apoio';

/** No movimento, o detalhe do lançamento passa para o anterior/próximo pelas setas (botões e teclado). */
test('detalhe do lançamento: setas passam de um lançamento para o outro', async ({ page, browser }) => {
  const abastecedor = await novaSessao(browser, 'marcos');
  try {
    await garantirMovimento(abastecedor);
    for (const v of await pendentes(abastecedor, 2)) {
      const r = await abastecedor.request.post('/api/abastecimentos', {
        headers: { 'idempotency-key': randomUUID() },
        multipart: {
          veiculo_id: v.veiculo_id,
          roleta: String((v.ultima_roleta ?? 100000) + 50),
          arla_l: '0',
          diesel_l: '40',
          foto: { name: 'f.jpg', mimeType: 'image/jpeg', buffer: FOTO },
        },
      });
      expect(r.ok(), await r.text()).toBeTruthy();
    }
  } finally {
    await abastecedor.context().close();
  }

  await entrar(page, 'admin', 'admin123');
  const atual = await (await page.request.get('/api/movimentos/atual')).json();
  await page.goto(`/movimento?id=${atual.movimento.id}`);
  await page.getByTestId('aba-ABASTECIDO').click();
  const linhas = page.locator('table tbody tr.clicavel');
  const total = await linhas.count();
  expect(total).toBeGreaterThanOrEqual(2);
  const n1 = (await linhas.nth(0).locator('td').first().innerText()).match(/\d+/)![0];
  const n2 = (await linhas.nth(1).locator('td').first().innerText()).match(/\d+/)![0];
  await linhas.nth(0).click();

  const det = page.getByTestId('detalhe-lancamento');
  await expect(det.getByTestId('posicao-lancamento')).toHaveText(`1 de ${total}`);
  await expect(det).toContainText(n1);
  await expect(det.getByTestId('lancamento-anterior')).toBeDisabled();
  await det.getByTestId('lancamento-proximo').click();
  await expect(det.getByTestId('posicao-lancamento')).toHaveText(`2 de ${total}`);
  await expect(det).toContainText(n2);
  await page.keyboard.press('ArrowLeft');
  await expect(det.getByTestId('posicao-lancamento')).toHaveText(`1 de ${total}`);
  await expect(det).toContainText(n1);
});
