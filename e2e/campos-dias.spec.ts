import { entrar, expect, garantirMovimento, novaSessao, pendentes, test } from './apoio';

const NOMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/**
 * Campo extra só em alguns dias (ex.: "Água conferida?" aos sábados) com alerta ao abrir o lançamento.
 * Usa o dia do movimento aberto como o "dia marcado". Remove o campo ao terminar.
 */
test('campo por dia da semana: alerta ao abrir o lançamento, OK continua; nos outros dias não aparece', async ({ page, browser }) => {
  const admin = await novaSessao(browser, 'admin', 'admin123', { viewport: { width: 1280, height: 900 } });
  try {
    await entrar(page, 'marcos');
    await garantirMovimento(page);
    const dataRef: string = (await (await page.request.get('/api/movimentos/atual')).json()).movimento.data_referencia;
    const hoje = new Date(`${dataRef.slice(0, 10)}T12:00:00Z`).getUTCDay();

    await admin.goto('/configuracoes/lancamento');
    await admin.getByTestId('novo-campo-extra').fill('Água conferida?');
    await admin.getByTestId('incluir-campo-extra').click();
    const bloco = admin.getByTestId('cfg-extra-agua_conferida');
    await bloco.getByTestId('cfg-extra-tipo').selectOption('sim_nao');
    await bloco.getByTestId('cfg-extra-obrigatorio').check();
    await bloco.getByTestId('cfg-campo-dias').getByRole('button', { name: NOMES[hoje], exact: true }).click();
    await expect(bloco).toContainText(`Pedido só ${NOMES[hoje]}`);
    await bloco.getByTestId('cfg-campo-alerta').fill('Confira a água do reservatório antes de abastecer.');
    await admin.getByTestId('fechar-campo').click();
    await expect(admin.getByTestId('linha-campo-agua_conferida')).toContainText(`só ${NOMES[hoje]} · com alerta`);
    await admin.getByTestId('salvar-config').click();
    await expect(admin.getByTestId('salvar-config')).toBeDisabled();

    // no dia marcado: alerta antes do formulário; depois do OK, o campo está lá
    const [v, v2] = await pendentes(page, 2);
    await page.goto(`/lancar?veiculo=${v.veiculo_id}`);
    await expect(page.getByTestId('aviso-do-dia')).toContainText('Confira a água do reservatório');
    await page.getByTestId('ok-aviso').click();
    await expect(page.getByTestId('aviso-do-dia')).toHaveCount(0);
    await expect(page.getByTestId('campo-extra-agua_conferida')).toBeVisible();

    // em outro dia: nem alerta nem campo
    await admin.getByTestId('editar-campo-agua_conferida').click();
    await admin.getByTestId('cfg-campo-dias').getByRole('button', { name: NOMES[(hoje + 1) % 7], exact: true }).click();
    await admin.getByTestId('cfg-campo-dias').getByRole('button', { name: NOMES[hoje], exact: true }).click();
    await admin.getByTestId('fechar-campo').click();
    await admin.getByTestId('salvar-config').click();
    await expect(admin.getByTestId('salvar-config')).toBeDisabled();
    await page.goto(`/lancar?veiculo=${v2.veiculo_id}`);
    await expect(page.getByTestId('veiculo-escolhido')).toBeVisible();
    await expect(page.getByTestId('aviso-do-dia')).toHaveCount(0);
    await expect(page.getByTestId('campo-extra-agua_conferida')).toHaveCount(0);
  } finally {
    await admin.request.post('/api/configuracoes/restaurar', { data: { chaves: ['campos_extras', 'ordem_campos'] } });
    await admin.context().close();
  }
});
