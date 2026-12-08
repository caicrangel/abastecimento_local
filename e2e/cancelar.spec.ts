import { entrar, expect, novaSessao, test } from './apoio';

test('iniciou por engano: cancela enquanto nenhum veículo foi preenchido; depois do primeiro, não', async ({ page, browser }) => {
  // começa do zero: o admin exclui o movimento de hoje
  const admin = await novaSessao(browser, 'admin', 'admin123');
  const hoje = (await (await admin.request.get('/api/movimentos')).json())[0];
  const r = await admin.request.delete(`/api/movimentos/${hoje.id}`, { data: { justificativa: 'Teste de cancelamento' } });
  expect(r.ok(), await r.text()).toBeTruthy();
  await admin.context().close();

  await entrar(page, 'pedro');
  await page.goto('/');
  await page.getByTestId('btn-abrir').click();
  await page.getByTestId('confirmar-abrir').click();
  await expect(page.getByTestId('quadro')).toBeVisible();
  // nenhum preenchido: pode cancelar
  await page.getByTestId('btn-cancelar-movimento').click();
  await page.getByTestId('confirmar-cancelar-movimento').click();
  await expect(page.getByTestId('toast').last()).toContainText('cancelado');
  await expect(page.getByTestId('btn-abrir')).toBeVisible();

  // inicia de novo e preenche um: o cancelar some
  await page.getByTestId('btn-abrir').click();
  await page.getByTestId('confirmar-abrir').click();
  await expect(page.getByTestId('aviso-cancelar')).toBeVisible();
  const atual = await (await page.request.get('/api/movimentos/atual')).json();
  const motivos = (await (await page.request.get('/api/configuracoes/publico')).json()).motivos as { id: string }[];
  const v = (atual.quadro.itens as { veiculo_id: string; na_lista: boolean }[]).find((i) => i.na_lista)!;
  const m = await page.request.patch(`/api/movimentos/${atual.movimento.id}/veiculos/${v.veiculo_id}`, {
    data: { situacao: 'NAO_ABASTECIDO', roleta_nao_lida_motivo: 'Outro', motivo_id: motivos[0].id, ciencia: true },
  });
  expect(m.ok(), await m.text()).toBeTruthy();
  await page.reload();
  await expect(page.getByTestId('quadro')).toBeVisible();
  await expect(page.getByTestId('aviso-cancelar')).toHaveCount(0);
});
