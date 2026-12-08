import { celula, entrar, expect, garantirMovimento, novaSessao, pendentes, preencherESalvar, test } from './apoio';

test.describe.serial('Noite do abastecedor', () => {
  test('lança pelo formulário: escolhe veículo → roleta → foto → ARLA → diesel → salvar → some da lista', async ({ page }) => {
    await entrar(page, 'marcos');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    await page.goto('/lancar');
    await page.getByTestId('busca-veiculo').fill(v.numero_ordem);
    await page.getByTestId('opcao-veiculo').filter({ hasText: v.numero_ordem }).first().click();
    await preencherESalvar(page, v);
    await expect(page.getByTestId('toast')).toContainText(`${v.numero_ordem} concluído`);
    await page.getByTestId('busca-veiculo').fill(v.numero_ordem);
    await expect(page.getByTestId('opcao-veiculo').filter({ hasText: new RegExp(`^\\s*${v.numero_ordem}`) })).toHaveCount(0);
  });

  test('lança pelo quadro: célula cinza → formulário → salvar → célula verde', async ({ page }) => {
    await entrar(page, 'joana');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    await page.goto('/');
    await celula(page, v.numero_ordem).click();
    await page.getByTestId('btn-lancar-veiculo').click();
    await preencherESalvar(page, v);
    await expect(page).toHaveURL(/\/(\?ok=.*)?$/);
    await expect(celula(page, v.numero_ordem)).toHaveAttribute('data-situacao', 'ABASTECIDO');
  });

  test('concorrência: dois abastecedores no mesmo veículo → o segundo recebe "já lançado por"', async ({ page, browser }) => {
    await entrar(page, 'marcos');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    const outro = await novaSessao(browser, 'pedro');
    for (const p of [page, outro]) {
      await p.goto(`/lancar?veiculo=${v.veiculo_id}`);
      await expect(p.getByTestId('veiculo-escolhido')).toContainText(v.numero_ordem);
    }
    await preencherESalvar(page, v);
    await expect(page.getByTestId('toast')).toContainText('concluído');
    await preencherESalvar(outro, v);
    await expect(outro.getByTestId('toast')).toContainText(/já (foi )?lançado por Marcos/i);
    // formulário volta ao normal (sem veículo escolhido)
    await expect(outro.getByTestId('busca-veiculo')).toBeVisible();
    await outro.context().close();
  });

  test('seleção múltipla: segurar → +4 → "Não abasteceram (5)" → 5 vermelhas; desfazer uma → 4', async ({ page }) => {
    await entrar(page, 'pedro');
    await garantirMovimento(page);
    const alvos = await pendentes(page, 5);
    await page.goto('/');
    const primeira = celula(page, alvos[0].numero_ordem);
    // centraliza o número (fora da tela o toque cairia na barra de navegação de baixo)
    await primeira.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const caixa = (await primeira.boundingBox())!;
    await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await expect(page.getByTestId('barra-selecao')).toBeVisible();
    // toque logo em seguida em outro número também seleciona
    for (const v of alvos.slice(1)) await celula(page, v.numero_ordem).click();
    await expect(page.getByTestId('btn-nao-abasteceram')).toContainText('(5)');
    await page.getByTestId('btn-nao-abasteceram').click();
    for (const v of alvos) await page.getByLabel(`Roleta do ${v.numero_ordem}`).fill(String((v.ultima_roleta ?? 100000) + 50));
    await page.getByTestId('lote').getByTestId('motivo').first().click();
    await page.getByTestId('lote').getByTestId('ciencia').check();
    await page.getByTestId('confirmar-lote').click();
    for (const v of alvos) await expect(celula(page, v.numero_ordem)).toHaveAttribute('data-situacao', 'NAO_ABASTECIDO');

    await celula(page, alvos[0].numero_ordem).click();
    await page.getByTestId('btn-desfazer').click();
    await expect(celula(page, alvos[0].numero_ordem)).toHaveAttribute('data-situacao', 'PENDENTE');
    const vermelhas = await Promise.all(alvos.map((v) => celula(page, v.numero_ordem).getAttribute('data-situacao')));
    expect(vermelhas.filter((s) => s === 'NAO_ABASTECIDO')).toHaveLength(4);
  });

  test('toque rápido abre o resumo do veículo (não entra em seleção)', async ({ page }) => {
    await entrar(page, 'marcos');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    await page.goto('/');
    await celula(page, v.numero_ordem).click();
    await expect(page.getByTestId('resumo-veiculo')).toBeVisible();
    await expect(page.getByTestId('barra-selecao')).toHaveCount(0);
  });

  test('marca não abastecido pelo quadro e depois "chegou" → verde', async ({ page }) => {
    await entrar(page, 'joana');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    await page.goto('/');
    await celula(page, v.numero_ordem).click();
    await page.getByTestId('btn-nao-abasteceu').click();
    await page.getByTestId('campo-roleta').fill(String((v.ultima_roleta ?? 100000) + 30));
    await page.getByTestId('motivo').first().click();
    await page.getByTestId('ciencia').check();
    await page.getByTestId('confirmar-nao').click();
    await expect(celula(page, v.numero_ordem)).toHaveAttribute('data-situacao', 'NAO_ABASTECIDO');

    await celula(page, v.numero_ordem).click();
    await page.getByTestId('btn-chegou').click();
    await expect(page.getByTestId('veiculo-escolhido')).toContainText(v.numero_ordem);
    const r = await page.request.get('/api/lancamento/pendentes?incluir=' + v.veiculo_id);
    const atual = (await r.json()).veiculos.find((x: { veiculo_id: string }) => x.veiculo_id === v.veiculo_id);
    await preencherESalvar(page, { ...v, ultima_roleta: atual?.ultima_roleta ?? v.ultima_roleta });
    await page.goto('/');
    await expect(celula(page, v.numero_ordem)).toHaveAttribute('data-situacao', 'ABASTECIDO');
  });

  test('atualização automática: lançamento num celular aparece no quadro do outro', async ({ page, browser }) => {
    await entrar(page, 'marcos');
    await garantirMovimento(page);
    const [v] = await pendentes(page, 1);
    await page.goto('/');
    await expect(celula(page, v.numero_ordem)).toHaveAttribute('data-situacao', 'PENDENTE');
    const outro = await novaSessao(browser, 'pedro');
    await outro.goto(`/lancar?veiculo=${v.veiculo_id}`);
    await preencherESalvar(outro, v);
    await expect(outro.getByTestId('toast')).toContainText('concluído');
    await expect(celula(page, v.numero_ordem)).toHaveAttribute('data-situacao', 'ABASTECIDO', { timeout: 15_000 });
    await outro.context().close();
  });
});
