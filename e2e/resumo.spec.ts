import { entrar, expect, garantirMovimento, pendentes, preencherESalvar, test } from './apoio';

test('abastecedor: navegação Painel, Movimentos e Resumo; Resumo mostra a noite dele', async ({ page }) => {
  await entrar(page, 'marcos');
  await garantirMovimento(page);
  const nav = page.getByRole('navigation', { name: 'Navegação' });
  await expect(nav.getByRole('link')).toHaveText([/Painel/, /Movimentos/, /Resumo/]);
  await expect(nav.getByRole('link', { name: /Lançar/ })).toHaveCount(0);

  // lança um veículo e confere que aparece em "Minha noite"
  const [v] = await pendentes(page, 1);
  await page.goto(`/lancar?veiculo=${v.veiculo_id}`);
  await preencherESalvar(page, v);
  await expect(page.getByTestId('toast')).toContainText('concluído');

  await nav.getByRole('link', { name: /Resumo/ }).click();
  const resumo = page.getByTestId('resumo');
  await expect(resumo).toContainText('Noite da equipe');
  await expect(resumo).toContainText('Minha noite');
  await expect(page.getByTestId('meus-lista')).toContainText(v.numero_ordem);
});

test('Painel tem atalho para lançar máquina / fora da lista', async ({ page }) => {
  await entrar(page, 'joana');
  await garantirMovimento(page);
  await page.getByTestId('btn-lancar-maquina').click();
  await expect(page).toHaveURL(/\/lancar\?maquinas=1/);
  await expect(page.getByTestId('busca-veiculo')).toBeVisible();
  // só máquinas e fora da lista: os ônibus da lista do movimento não aparecem aqui
  const r = await (await page.request.get('/api/lancamento/pendentes?maquinas=1')).json();
  expect(r.veiculos.every((v: { na_lista: boolean }) => !v.na_lista)).toBe(true);
  const [onibus] = await pendentes(page, 1);
  await expect(page.getByTestId('opcao-veiculo').filter({ hasText: onibus.numero_ordem })).toHaveCount(0);
});
