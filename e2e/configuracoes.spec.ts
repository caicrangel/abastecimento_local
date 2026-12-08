import { entrar, expect, novaSessao, test } from './apoio';

test.describe.serial('Configurações (admin)', () => {
  test('aparência: prévia ao vivo, salvar vale para todos, restaurar padrão', async ({ page, browser }) => {
    await entrar(page, 'admin', 'admin123');
    await page.goto('/configuracoes/aparencia');
    const nome = `Pátio ${Date.now().toString(36)}`;
    await page.getByTestId('cfg-nome-app').fill(nome);
    await page.getByRole('radio', { name: 'Escuro' }).first().click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page).toHaveTitle(nome);
    await page.getByTestId('salvar-config').click();
    await expect(page.getByTestId('toast')).toContainText('salvas');

    const outro = await novaSessao(browser, 'joana');
    await expect(outro).toHaveTitle(nome);
    await expect(outro.locator('html')).toHaveAttribute('data-theme', 'dark');
    await outro.context().close();

    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Restaurar padrão' }).click();
    await expect(page.getByTestId('cfg-nome-app')).toHaveValue('CBH Abastecimento');
  });

  test('motivos de não abastecimento: incluir e desativar', async ({ page }) => {
    await entrar(page, 'admin', 'admin123');
    await page.goto('/configuracoes/motivos');
    const desc = `Vistoria ${Date.now().toString(36)}`;
    await page.getByTestId('novo-motivo').fill(desc);
    await page.getByTestId('incluir-motivo').click();
    const linha = page.getByTestId('lista-motivos').locator('div.flex', { hasText: desc }).first();
    await expect(linha).toBeVisible();
    const pub = await (await page.request.get('/api/configuracoes/publico')).json();
    expect(pub.motivos.map((m: { descricao: string }) => m.descricao)).toContain(desc);
    await linha.getByRole('button', { name: 'Desativar' }).click();
    await expect(linha).toContainText('desativado');
  });

  test('lançamento: atalhos de ARLA incluídos aparecem para o abastecedor', async ({ page }) => {
    await entrar(page, 'admin', 'admin123');
    await page.goto('/configuracoes/lancamento');
    await page.getByTestId('editar-campo-arla').click();
    const atalhos = page.getByTestId('atalhos-arla');
    const antes = (await (await page.request.get('/api/configuracoes/publico')).json()).atalhos_arla as number[];
    if (antes.length >= 8) await atalhos.getByRole('button', { name: 'Remover' }).last().click();
    const litros = [45, 55, 65, 75, 85].find((n) => !antes.includes(n))!;
    await atalhos.getByPlaceholder('Litros (ex.: 15)').fill(String(litros));
    await atalhos.getByRole('button', { name: 'Incluir' }).click();
    await page.getByTestId('fechar-campo').click();
    await page.getByTestId('salvar-config').click();
    await expect(page.getByTestId('toast')).toContainText('salvas');
    const pub = await (await page.request.get('/api/configuracoes/publico')).json();
    expect(pub.atalhos_arla).toContain(litros);
  });
});
