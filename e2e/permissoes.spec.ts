import { entrar, expect, novaSessao, test } from './apoio';

test('abastecedor recebe 403 nas rotas de admin e não vê Configurações', async ({ page }) => {
  await entrar(page, 'marcos');
  for (const rota of ['/api/usuarios', '/api/configuracoes', '/api/auditoria']) {
    expect((await page.request.get(rota)).status(), rota).toBe(403);
  }
  await page.goto('/configuracoes');
  await expect(page).not.toHaveURL(/configuracoes/);
});

test('senha provisória obriga a troca; usuário inativo não entra', async ({ page, browser }) => {
  await entrar(page, 'admin', 'admin123');
  const login = `teste${Date.now().toString(36)}`;
  const criado = await page.request.post('/api/usuarios', { data: { nome: 'Teste E2E', login, perfil: 'ABASTECEDOR', senha: 'prov123' } });
  expect(criado.ok()).toBeTruthy();
  const novo = await criado.json();

  const p2 = await browser.newPage();
  await p2.goto('/');
  await p2.fill('#login', login);
  await p2.fill('#senha', 'prov123');
  await p2.keyboard.press('Enter');
  await expect(p2).toHaveURL(/trocar-senha/);
  await p2.goto('/lancar');
  await expect(p2).toHaveURL(/trocar-senha/);
  expect((await p2.request.get('/api/movimentos/atual')).status()).toBe(403);
  await p2.fill('#atual', 'prov123');
  await p2.fill('#nova', 'nova-senha-1');
  await p2.fill('#conf', 'nova-senha-1');
  await p2.keyboard.press('Enter');
  await expect(p2).not.toHaveURL(/trocar-senha/);
  await p2.close();

  await page.request.patch(`/api/usuarios/${novo.id}`, { data: { ativo: false } });
  const p3 = await browser.newPage();
  await p3.goto('/');
  await p3.fill('#login', login);
  await p3.fill('#senha', 'nova-senha-1');
  await p3.keyboard.press('Enter');
  await expect(p3.getByTestId('erro-login')).toBeVisible();
  await p3.close();
  void novaSessao;
});
