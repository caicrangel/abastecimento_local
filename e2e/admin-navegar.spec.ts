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

/** Tocar num alerta do painel abre o detalhamento; tocar no veículo abre o lançamento. */
test('alerta do painel abre o detalhamento e o lançamento do veículo', async ({ page, browser }) => {
  const abastecedor = await novaSessao(browser, 'marcos');
  let numero = '';
  try {
    await garantirMovimento(abastecedor);
    const v = (await pendentes(abastecedor, 3)).find((x) => (x.ultima_roleta ?? 0) > 100)!;
    numero = v.numero_ordem;
    const r = await abastecedor.request.post('/api/abastecimentos', {
      headers: { 'idempotency-key': randomUUID() },
      multipart: {
        veiculo_id: v.veiculo_id,
        roleta: String(v.ultima_roleta! - 10),
        confirma_leitura: 'true',
        arla_l: '0',
        diesel_l: '40',
        foto: { name: 'f.jpg', mimeType: 'image/jpeg', buffer: FOTO },
      },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
  } finally {
    await abastecedor.context().close();
  }

  await entrar(page, 'admin', 'admin123');
  await page.goto('/');
  await page.getByTestId('alerta-ROLETA_MENOR').click();
  const sheet = page.getByTestId('detalhe-alerta');
  await expect(sheet).toBeVisible();
  const linha = sheet.getByTestId(`linha-alerta-${numero}`);
  await linha.click();
  const det = page.getByTestId('detalhe-lancamento');
  await expect(det).toContainText(numero);
  await det.getByRole('button', { name: 'Fechar' }).first().click();
  await expect(page.getByTestId('detalhe-alerta')).toBeVisible();
});

/** Filtros na tabela do movimento: busca por nº, contagem, limpar; as setas do detalhe seguem a lista filtrada. */
test('filtros do movimento: nº de ordem, alerta e limpar', async ({ page, browser }) => {
  const abastecedor = await novaSessao(browser, 'marcos');
  let numero = '';
  try {
    await garantirMovimento(abastecedor);
    const vs = await pendentes(abastecedor, 2);
    numero = vs[0].numero_ordem;
    for (const v of vs) {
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

  await page.getByTestId('filtro-numero').fill(numero);
  await expect(linhas).toHaveCount(1);
  await expect(page.getByTestId('filtro-contagem')).toContainText(`1 de ${total}`);
  await linhas.first().click();
  const det = page.getByTestId('detalhe-lancamento');
  await expect(det).toContainText(numero);
  // um só na lista filtrada: sem setas
  await expect(det.getByTestId('posicao-lancamento')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.getByTestId('filtro-numero').fill('');
  await page.getByTestId('filtro-numero').fill('9999999');
  await expect(linhas).toHaveCount(0);
  await expect(page.getByText('Nenhum veículo com esses filtros.')).toBeVisible();
  await page.getByTestId('limpar-filtros').click();
  await expect(linhas).toHaveCount(total);
  await page.getByTestId('filtro-alerta').selectOption('sem');
  expect(await linhas.count()).toBeLessThanOrEqual(total);
});
