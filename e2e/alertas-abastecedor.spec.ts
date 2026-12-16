import { randomUUID } from 'node:crypto';
import { entrar, expect, FOTO, garantirMovimento, novaSessao, pendentes, test } from './apoio';

/** O abastecedor vê os alertas dos lançamentos dele (e de todos) e volta no veículo tocando no número. */
test('painel de alertas do abastecedor: roleta menor aparece em "Meus" e abre o veículo', async ({ page, browser }) => {
  await entrar(page, 'marcos');
  await garantirMovimento(page);
  const v = (await pendentes(page, 5)).find((x) => (x.ultima_roleta ?? 0) > 100)!;
  const r = await page.request.post('/api/abastecimentos', {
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

  await page.goto('/');
  const painel = page.getByTestId('alertas-abastecedor');
  await expect(painel).toBeVisible();
  // no celular começa recolhido, com o resumo em pílulas
  await expect(painel.getByTestId('alertas-resumo')).toContainText('Roleta menor');
  await painel.getByTestId('alertas-alternar').click();
  const grupo = painel.getByTestId('alertas-grupo-roleta-menor');
  await expect(grupo).toBeVisible();
  await grupo.getByTestId(`alerta-veiculo-${v.numero_ordem}`).click();
  await expect(page.getByRole('dialog')).toContainText(v.numero_ordem);

  // outro abastecedor: o alerta não é dele, só aparece em "Todos"
  const outro = await novaSessao(browser, 'pedro');
  try {
    await outro.goto('/');
    const p2 = outro.getByTestId('alertas-abastecedor');
    await expect(p2).toBeVisible();
    await p2.getByTestId('alertas-alternar').click();
    await expect(p2.getByTestId(`alerta-veiculo-${v.numero_ordem}`)).toHaveCount(0);
    await p2.getByTestId('alertas-todos').click();
    await expect(p2.getByTestId('alertas-grupo-roleta-menor').getByTestId(`alerta-veiculo-${v.numero_ordem}`)).toBeVisible();
  } finally {
    await outro.context().close();
  }
});
