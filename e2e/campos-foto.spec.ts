import { celula, entrar, expect, FOTO, garantirMovimento, novaSessao, pendentes, preencherESalvar, test } from './apoio';

/**
 * Campo criado com "Exigir foto": o abastecedor responde e tira a foto para comprovar;
 * sem a foto não salva. A foto aparece no detalhe. Remove o campo ao terminar.
 */
test('campo com "Exigir foto": pede a foto no lançamento e mostra no detalhe', async ({ page, browser }) => {
  const admin = await novaSessao(browser, 'admin', 'admin123', { viewport: { width: 1280, height: 900 } });
  try {
    await admin.goto('/configuracoes/lancamento');
    await admin.getByTestId('novo-campo-extra').fill('Reservatório de água');
    await admin.getByTestId('incluir-campo-extra').click();
    const bloco = admin.getByTestId('cfg-extra-reservatorio_de_agua');
    await bloco.getByTestId('cfg-extra-tipo').selectOption('sim_nao');
    await bloco.getByTestId('cfg-extra-obrigatorio').check();
    await bloco.getByTestId('cfg-extra-exigir-foto').check();
    await admin.getByTestId('fechar-campo').click();
    await expect(admin.getByTestId('linha-campo-reservatorio_de_agua')).toContainText('Sim / Não + foto');
    await admin.getByTestId('salvar-config').click();
    await expect(admin.getByTestId('salvar-config')).toBeDisabled();

    await entrar(page, 'marcos');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    await page.goto(`/lancar?veiculo=${v.veiculo_id}`);
    const campo = page.getByTestId('campo-extra-reservatorio_de_agua');
    await campo.getByRole('button', { name: 'Sim' }).click();
    await preencherESalvar(page, v);
    await expect(campo).toContainText('tire a foto para comprovar');
    await page.getByTestId('foto-extra-reservatorio_de_agua').setInputFiles({ name: 'agua.jpg', mimeType: 'image/jpeg', buffer: FOTO });
    await expect(page.getByTestId('previa-foto-extra-reservatorio_de_agua')).toBeVisible();
    await page.getByTestId('btn-salvar').click();
    const confirmar = page.getByTestId('btn-confirmar');
    if (await confirmar.isVisible().catch(() => false)) await confirmar.click();
    await expect(page.getByTestId('toast').last()).toContainText('concluído');

    await page.goto('/');
    await celula(page, v.numero_ordem).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await celula(page, v.numero_ordem).click();
    await page.getByTestId('btn-ver-lancamento').click();
    await expect(page.getByTestId('ver-foto-extra-reservatorio_de_agua')).toBeVisible();
  } finally {
    await admin.request.post('/api/configuracoes/restaurar', { data: { chaves: ['campos_extras', 'ordem_campos'] } });
    await admin.context().close();
  }
});

/** Campo do sistema (roleta) com "Exigir foto": ao digitar a leitura, pede a foto de contraprova. */
test('roleta com "Exigir foto": pede a foto ao digitar a leitura', async ({ page, browser }) => {
  const admin = await novaSessao(browser, 'admin', 'admin123', { viewport: { width: 1280, height: 900 } });
  try {
    await admin.goto('/configuracoes/lancamento');
    await admin.getByTestId('editar-campo-roleta').click();
    await admin.getByTestId('cfg-sis-exigir-foto').check();
    await admin.getByTestId('fechar-campo').click();
    await expect(admin.getByTestId('linha-campo-roleta')).toContainText('Número inteiro + foto');
    await admin.getByTestId('salvar-config').click();
    await expect(admin.getByTestId('salvar-config')).toBeDisabled();

    await entrar(page, 'marcos');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    await page.goto(`/lancar?veiculo=${v.veiculo_id}`);
    await preencherESalvar(page, v);
    await expect(page.getByTestId('foto-sis-roleta')).toContainText('tire a foto para comprovar');
    await page.getByTestId('foto-extra-sis_roleta').setInputFiles({ name: 'roleta.jpg', mimeType: 'image/jpeg', buffer: FOTO });
    await page.getByTestId('btn-salvar').click();
    const confirmar = page.getByTestId('btn-confirmar');
    if (await confirmar.isVisible().catch(() => false)) await confirmar.click();
    await expect(page.getByTestId('toast').last()).toContainText('concluído');

    await page.goto('/');
    await celula(page, v.numero_ordem).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await celula(page, v.numero_ordem).click();
    await page.getByTestId('btn-ver-lancamento').click();
    await expect(page.getByTestId('ver-foto-extra-sis_roleta')).toBeVisible();
  } finally {
    await admin.request.post('/api/configuracoes/restaurar', { data: { chaves: ['campos_sistema'] } });
    await admin.context().close();
  }
});
