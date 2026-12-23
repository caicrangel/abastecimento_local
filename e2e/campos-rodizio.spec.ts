import { entrar, expect, garantirMovimento, novaSessao, test } from './apoio';

interface Pend { veiculo_id: string; numero_ordem: string; rodizio: { devidos: Record<string, string> } | null }

/**
 * Campo em rodízio (ex.: conferir água com a frota dividida pela semana): o admin liga o rodízio,
 * vê a divisão e muda o dia de um veículo; o abastecedor só vê o campo nos veículos do dia e no painel de alertas.
 */
test('rodízio: frota dividida pelos dias, campo só nos veículos do dia, admin muda o dia', async ({ page, browser }) => {
  const admin = await novaSessao(browser, 'admin', 'admin123', { viewport: { width: 1280, height: 900 } });
  try {
    await entrar(page, 'marcos');
    await garantirMovimento(page);

    await admin.goto('/configuracoes/lancamento');
    await admin.getByTestId('novo-campo-extra').fill('Conferir água');
    await admin.getByTestId('incluir-campo-extra').click();
    const bloco = admin.getByTestId('cfg-extra-conferir_agua');
    await bloco.getByTestId('cfg-extra-tipo').selectOption('sim_nao');
    await bloco.getByTestId('cfg-extra-obrigatorio').check();
    await bloco.getByTestId('cfg-extra-quando').getByRole('radio', { name: 'Rodízio: frota dividida pelos dias' }).click();
    await expect(bloco.getByTestId('cfg-campo-dias')).toHaveCount(0);
    await expect(bloco.getByTestId('cfg-rodizio-salvar')).toBeVisible();
    await admin.getByTestId('fechar-campo').click();
    await expect(admin.getByTestId('linha-campo-conferir_agua')).toContainText('rodízio semanal');
    await admin.getByTestId('salvar-config').click();
    await expect(admin.getByTestId('salvar-config')).toBeDisabled();

    // divisão da frota: 7 dias, por igual
    await admin.reload();
    await admin.getByTestId('editar-campo-conferir_agua').click();
    await admin.getByTestId('cfg-rodizio-ver').click();
    const frota = admin.getByTestId('rodizio-frota');
    await expect(frota.locator('.rodizio-dia')).toHaveCount(7);

    // abastecedor: o campo aparece só nos veículos do dia
    const pend = (await (await page.request.get('/api/lancamento/pendentes')).json()).veiculos as Pend[];
    const doDia = pend.find((p) => p.rodizio?.devidos.conferir_agua)!;
    const fora = pend.find((p) => !p.rodizio?.devidos.conferir_agua)!;
    expect(doDia, 'algum veículo do dia').toBeTruthy();
    await page.goto(`/lancar?veiculo=${doDia.veiculo_id}`);
    await expect(page.getByTestId('campo-extra-conferir_agua')).toBeVisible();
    await page.goto(`/lancar?veiculo=${fora.veiculo_id}`);
    await expect(page.getByTestId('veiculo-escolhido')).toBeVisible();
    await expect(page.getByTestId('campo-extra-conferir_agua')).toHaveCount(0);

    // painel de alertas: os veículos de hoje
    await page.goto('/');
    const painel = page.getByTestId('alertas-abastecedor');
    await expect(painel.getByTestId('alertas-resumo').or(painel.getByTestId('alertas-grupo-rodizio-conferir_agua')).first()).toContainText('Conferir água');

    // admin muda o dia de um veículo do dia: some do lançamento de hoje
    await frota.getByTestId(`rodizio-veiculo-${doDia.numero_ordem}`).click();
    const mover = admin.getByTestId('rodizio-mover');
    await expect(mover).toBeVisible();
    const hoje = await frota.locator('.rodizio-dia.hoje').getAttribute('data-testid');
    const outro = (Number(hoje!.split('-').pop()) + 1) % 7;
    await mover.getByTestId(`rodizio-mover-${outro}`).click();
    await expect(frota.getByTestId(`rodizio-dia-${outro}`).getByTestId(`rodizio-veiculo-${doDia.numero_ordem}`)).toBeVisible();
    await page.goto(`/lancar?veiculo=${doDia.veiculo_id}`);
    await expect(page.getByTestId('veiculo-escolhido')).toBeVisible();
    await expect(page.getByTestId('campo-extra-conferir_agua')).toHaveCount(0);
  } finally {
    await admin.request.post('/api/configuracoes/restaurar', { data: { chaves: ['campos_extras', 'ordem_campos'] } });
    await admin.context().close();
  }
});
