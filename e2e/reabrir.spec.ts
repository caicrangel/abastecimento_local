import { entrar, expect, garantirMovimento, novaSessao, test } from './apoio';

/**
 * Abastecedor reabre o movimento durante o plantão.
 * Fecha pela API do admin forçando (marca os pendentes) para não depender do estado dos outros testes.
 */
test('abastecedor reabre o movimento fechado ainda no plantão e fecha de novo', async ({ page, browser }) => {
  const admin = await novaSessao(browser, 'admin', 'admin123');
  await garantirMovimento(admin);
  const estado = await (await admin.request.get('/api/movimentos/atual')).json();
  const movId = estado.movimento.id as string;
  // resolve o que faltar: marca os pendentes como não abastecidos (sem roleta = "não consegui ler")
  const pend = (estado.quadro.itens as { veiculo_id: string; situacao: string; na_lista: boolean; }[]).filter((i) => i.na_lista && i.situacao === 'PENDENTE');
  const motivos = (await (await admin.request.get('/api/configuracoes/publico')).json()).motivos as { id: string }[];
  for (const p of pend) {
    const r = await admin.request.patch(`/api/movimentos/${movId}/veiculos/${p.veiculo_id}`, {
      data: { situacao: 'NAO_ABASTECIDO', roleta_nao_lida_motivo: 'Outro', motivo_id: motivos[0].id, ciencia: true },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
  }
  expect((await admin.request.post(`/api/movimentos/${movId}/fechar`)).ok()).toBeTruthy();
  await admin.context().close();

  await entrar(page, 'marcos');
  await page.goto('/');
  await expect(page.getByTestId('movimento-fechado')).toContainText('dá para reabrir');
  await page.getByTestId('btn-reabrir-plantao').click();
  await expect(page.getByTestId('confirmar-reabrir')).toBeDisabled();
  await page.getByRole('button', { name: 'Corrigir um lançamento' }).click();
  await page.getByTestId('confirmar-reabrir').click();
  await expect(page.getByTestId('toast')).toContainText('reaberto');
  await expect(page.getByTestId('cabecalho-movimento')).toContainText('Aberto');
  await expect(page.getByTestId('btn-reabrir-plantao')).toHaveCount(0);
});
