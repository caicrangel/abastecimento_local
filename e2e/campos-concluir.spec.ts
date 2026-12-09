import { celula, entrar, expect, FOTO, garantirMovimento, novaSessao, pendentes, test } from './apoio';

/**
 * Plantão com dois veículos ao mesmo tempo: roleta e foto agora, diesel e ARLA no fim.
 * Com "pode concluir depois", o lançamento salva em branco, o número fica laranja e
 * qualquer abastecedor completa pelo botão "Concluir lançamento". Roda no fim e devolve o padrão.
 */
test('concluir depois: salva sem diesel/ARLA, fica laranja e outro abastecedor conclui', async ({ page, browser }) => {
  const admin = await novaSessao(browser, 'admin', 'admin123', { viewport: { width: 1280, height: 900 } });
  const joana = await novaSessao(browser, 'joana');
  try {
    await admin.goto('/configuracoes/lancamento');
    for (const id of ['diesel', 'arla']) {
      await admin.getByTestId(`editar-campo-${id}`).click();
      await admin.getByTestId(`cfg-sis-${id}`).getByRole('radio', { name: 'Obrigatório, pode concluir depois' }).click();
      await expect(admin.getByTestId('explica-concluir')).toBeVisible();
      await admin.getByTestId('fechar-campo').click();
    }
    await expect(admin.getByTestId('linha-campo-diesel')).toContainText('pode concluir depois');
    await admin.getByTestId('salvar-config').click();
    await expect(admin.getByTestId('salvar-config')).toBeDisabled();

    await entrar(page, 'marcos');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    await page.goto(`/lancar?veiculo=${v.veiculo_id}`);
    await expect(page.getByText('(pode concluir depois)').first()).toBeVisible();
    // só o que se pega dentro do veículo: roleta e foto
    await page.getByTestId('campo-roleta').fill(String((v.ultima_roleta ?? 100000) + 350));
    await page.getByTestId('input-foto').setInputFiles({ name: 'bomba.jpg', mimeType: 'image/jpeg', buffer: FOTO });
    await expect(page.getByTestId('previa-foto')).toBeVisible();
    await page.getByTestId('btn-salvar').click();
    const confirmar = page.getByTestId('btn-confirmar');
    if (await confirmar.isVisible().catch(() => false)) await confirmar.click();
    await expect(page.getByTestId('toast').last()).toContainText('falta concluir');

    // outro abastecedor vê o número laranja, com a legenda, e conclui
    await joana.goto('/');
    await expect(joana.getByTestId('legenda-concluir')).toBeVisible();
    const cel = celula(joana, v.numero_ordem);
    await expect(cel).toHaveAttribute('data-concluir', 'true');
    await expect(cel).toHaveClass(/conc/);
    await cel.click();
    await expect(joana.getByTestId('pill-concluir')).toBeVisible();
    await expect(joana.getByTestId('aviso-concluir')).toContainText('Diesel');
    await joana.getByTestId('btn-concluir-lancamento').click();
    await joana.getByTestId('confirmar-concluir').click();
    await expect(joana.getByText(/Informe o diesel/)).toBeVisible();
    await joana.getByTestId('concluir-diesel').fill(String(Math.round(v.tanque_diesel_l * 0.5)));
    if (v.usa_arla) await joana.getByTestId('concluir-arla').fill('12');
    await joana.getByTestId('confirmar-concluir').click();
    await expect(joana.getByTestId('toast').last()).toContainText(`${v.numero_ordem} concluído`);
    await expect(cel).toHaveAttribute('data-situacao', 'ABASTECIDO');
    await expect(cel).not.toHaveAttribute('data-concluir', 'true');
    await expect(cel).toHaveClass(/\bok\b/);
  } finally {
    await admin.request.post('/api/configuracoes/restaurar', { data: { chaves: ['campos_sistema'] } });
    await admin.context().close();
    await joana.context().close();
  }
});
