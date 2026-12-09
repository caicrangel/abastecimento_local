import { entrar, expect, garantirMovimento, novaSessao, pendentes, test } from './apoio';

/**
 * Configurações → Lançamento: os campos do sistema mudam nome, obrigatoriedade, ordem e tipos de veículo
 * e o formulário do abastecedor segue na hora. Roda no fim e devolve o padrão.
 */
test('campos do lançamento: renomear, ordem, foto opcional e km ligado valem no formulário', async ({ page, browser }) => {
  const admin = await novaSessao(browser, 'admin', 'admin123', { viewport: { width: 1280, height: 900 } });
  try {
    await admin.goto('/configuracoes/lancamento');
    // diesel vira "Combustível (L)" e sobe para o primeiro lugar
    await admin.getByTestId('editar-campo-diesel').click();
    await admin.getByTestId('cfg-sis-rotulo').fill('Combustível (L)');
    await expect(admin.getByTestId('cfg-sis-exemplo')).toHaveValue('0,0');
    await admin.getByTestId('cfg-sis-exemplo').fill('120,5');
    await admin.getByTestId('fechar-campo').click();
    for (let i = 0; i < 3; i++) await admin.getByRole('button', { name: 'Subir Combustível (L)' }).click();
    await expect(admin.getByRole('button', { name: 'Subir Combustível (L)' })).toBeDisabled();
    // foto opcional
    await admin.getByTestId('editar-campo-foto').click();
    await admin.getByTestId('cfg-sis-foto').getByRole('radio', { name: 'Opcional' }).click();
    await admin.getByTestId('fechar-campo').click();
    // km ligado e obrigatório
    await admin.getByTestId('ligar-campo-km').check();
    await admin.getByTestId('editar-campo-km').click();
    await admin.getByTestId('cfg-sis-km').getByRole('radio', { name: 'Obrigatório', exact: true }).click();
    await admin.getByTestId('fechar-campo').click();
    await admin.getByTestId('salvar-config').click();
    await expect(admin.getByTestId('salvar-config')).toBeDisabled();

    await entrar(page, 'marcos');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    await page.goto(`/lancar?veiculo=${v.veiculo_id}`);
    await expect(page.getByText('Combustível (L)')).toBeVisible();
    await expect(page.getByTestId('campo-diesel')).toHaveAttribute('placeholder', '120,5');
    await expect(page.getByTestId('campo-roleta')).toHaveAttribute('placeholder', '000000');
    await expect(page.getByTestId('campo-km')).toHaveAttribute('placeholder', '000000');
    // o combustível vem antes da roleta
    const yComb = (await page.getByTestId('campo-diesel').boundingBox())!.y;
    const yRoleta = (await page.getByTestId('campo-roleta').boundingBox())!.y;
    expect(yComb).toBeLessThan(yRoleta);
    await expect(page.getByText('(opcional)').first()).toBeVisible();

    // sem foto e sem km: o km obrigatório barra
    await page.getByTestId('campo-roleta').fill(String((v.ultima_roleta ?? 100000) + 380));
    if (v.usa_arla) await page.getByTestId('campo-arla').fill('10');
    await page.getByTestId('campo-diesel').fill(String(Math.round(v.tanque_diesel_l * 0.4)));
    await page.getByTestId('btn-salvar').click();
    await expect(page.getByText('Informe Odômetro (km).')).toBeVisible();
    await page.getByTestId('campo-km').fill('123456');
    await page.getByTestId('btn-salvar').click();
    const confirmar = page.getByTestId('btn-confirmar');
    if (await confirmar.isVisible().catch(() => false)) await confirmar.click();
    await expect(page.getByTestId('toast').last()).toContainText('concluído');
  } finally {
    await admin.request.post('/api/configuracoes/restaurar', { data: { chaves: ['campos_sistema', 'ordem_campos'] } });
    await admin.context().close();
  }
});
