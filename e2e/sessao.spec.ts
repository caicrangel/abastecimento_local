import { entrar, expect, garantirMovimento, novaSessao, test } from './apoio';

test('sair volta na hora para o login; o "voltar" do navegador não mostra o app; as outras abas saem junto', async ({ page }) => {
  await entrar(page, 'marcos');
  await page.goto('/resumo');
  await expect(page.getByTestId('resumo')).toBeVisible();
  // outra aba do mesmo usuário
  const outra = await page.context().newPage();
  await outra.goto('/');
  await expect(outra.getByTestId('menu-usuario')).toBeVisible();

  await page.getByTestId('menu-usuario').click();
  await page.getByTestId('sair').click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#login')).toBeVisible();
  // a outra aba também foi para o login
  await expect(outra).toHaveURL(/\/login$/);
  await expect(outra.locator('#senha')).toBeVisible();

  // voltar no histórico não reabre telas de quem saiu
  await page.goBack().catch(() => undefined);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.getByTestId('resumo')).toHaveCount(0);
  // e a API já não aceita o cookie
  expect((await page.request.get('/api/movimentos/atual')).status()).toBe(401);
});

test('janelas: digitar não perde o foco a cada letra', async ({ browser }) => {
  const admin = await novaSessao(browser, 'admin', 'admin123');
  await garantirMovimento(admin);
  const atual = await (await admin.request.get('/api/movimentos/atual')).json();
  await admin.goto(`/movimento?id=${atual.movimento.id}`);
  await admin.getByTestId('admin-excluir').click();
  const campo = admin.getByTestId('just-excluir');
  await campo.click();
  // tecla por tecla, sem clicar de novo no campo
  await admin.keyboard.type('Reaberto por engano');
  await expect(campo).toHaveValue('Reaberto por engano');
  await expect(campo).toBeFocused();
  await admin.keyboard.press('Escape');
  await expect(admin.getByTestId('excluir-movimento')).toHaveCount(0);
  await admin.context().close();
});
