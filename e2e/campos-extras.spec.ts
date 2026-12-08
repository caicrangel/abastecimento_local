import { celula, entrar, expect, FOTO, garantirMovimento, novaSessao, pendentes, preencherESalvar, test } from './apoio';

/**
 * Admin cria um campo extra em Configurações → Lançamento e ele aparece na hora para o abastecedor.
 * Roda no fim (projeto "fim-de-noite"): um campo obrigatório mudaria os outros testes. Remove o campo ao terminar.
 */
test('campo extra criado pelo admin aparece no lançamento, é obrigatório e sai no detalhe; foto trocada na correção', async ({ page, browser }) => {
  const admin = await novaSessao(browser, 'admin', 'admin123', { viewport: { width: 1280, height: 900 } });
  try {
    await admin.goto('/configuracoes/lancamento');
    await admin.getByTestId('novo-campo-extra').fill('Pneus calibrados');
    await admin.getByTestId('incluir-campo-extra').click();
    const bloco = admin.getByTestId('cfg-extra-pneus_calibrados');
    await expect(bloco).toBeVisible();
    await bloco.getByTestId('cfg-extra-tipo').selectOption('sim_nao');
    await bloco.getByTestId('cfg-extra-obrigatorio').check();
    await admin.getByTestId('fechar-campo').click();
    await admin.getByTestId('salvar-config').click();
    await expect(admin.getByTestId('salvar-config')).toBeDisabled();

    // abastecedor: o campo já está no formulário
    await entrar(page, 'marcos');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    await page.goto(`/lancar?veiculo=${v.veiculo_id}`);
    const campo = page.getByTestId('campo-extra-pneus_calibrados');
    await expect(campo).toBeVisible();
    // sem responder: não salva e aponta o campo
    await preencherESalvar(page, v);
    await expect(campo).toContainText('Informe Pneus calibrados');
    await campo.getByRole('button', { name: 'Sim' }).click();
    await page.getByTestId('btn-salvar').click();
    const confirmar = page.getByTestId('btn-confirmar');
    if (await confirmar.isVisible().catch(() => false)) await confirmar.click();
    await expect(page.getByTestId('toast').last()).toContainText('concluído');

    // detalhe mostra o valor; correção troca a foto
    await page.goto('/');
    await celula(page, v.numero_ordem).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await celula(page, v.numero_ordem).click();
    await page.getByTestId('btn-ver-lancamento').click();
    const detalhe = page.getByTestId('detalhe-lancamento');
    await expect(detalhe).toContainText('Pneus calibrados');
    await expect(detalhe).toContainText('Sim');
    await page.getByTestId('btn-corrigir').click();
    await page.getByTestId('corrigir-foto').setInputFiles({ name: 'nova.jpg', mimeType: 'image/jpeg', buffer: FOTO });
    await expect(page.getByTestId('previa-nova-foto')).toBeVisible();
    await page.getByTestId('salvar-correcao').click();
    await expect(page.getByTestId('toast').last()).toContainText('corrigido');
  } finally {
    await admin.request.put('/api/configuracoes', { data: { campos_extras: [] } });
    await admin.context().close();
  }
});
