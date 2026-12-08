import { entrar, expect, garantirMovimento, novaSessao, test } from './apoio';

/**
 * Abastecedor reabre o último movimento (enquanto o próximo não foi aberto).
 * Fecha pela API do admin forçando (marca os pendentes) para não depender do estado dos outros testes.
 */
test('fechado vai para Movimentos; só quem iniciou ou fechou reabre (os outros só consultam) e corrige', async ({ page, browser }) => {
  const admin = await novaSessao(browser, 'admin', 'admin123');
  await garantirMovimento(admin);
  const estado = await (await admin.request.get('/api/movimentos/atual')).json();
  const movId = estado.movimento.id as string;
  const abridor = String(estado.movimento.aberto_por_nome).toLowerCase();
  // janela de minutos zerada: a correção só pode vir da regra "corrige com o movimento aberto"
  expect((await admin.request.put('/api/configuracoes', { data: { janela_correcao_min: 0 } })).ok()).toBeTruthy();
  // resolve o que faltar: marca os pendentes como não abastecidos (sem roleta = "não consegui ler")
  const pend = (estado.quadro.itens as { veiculo_id: string; situacao: string; na_lista: boolean; }[]).filter((i) => i.na_lista && i.situacao === 'PENDENTE');
  const motivos = (await (await admin.request.get('/api/configuracoes/publico')).json()).motivos as { id: string }[];
  for (const p of pend) {
    const r = await admin.request.patch(`/api/movimentos/${movId}/veiculos/${p.veiculo_id}`, {
      data: { situacao: 'NAO_ABASTECIDO', roleta_nao_lida_motivo: 'Outro', motivo_id: motivos[0].id, ciencia: true },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
  }
  await admin.context().close();

  // marcos fecha pelo Painel
  await entrar(page, 'marcos');
  await page.goto('/');
  await page.getByTestId('btn-fechar-destaque').click();
  await page.getByTestId('confirmar-fechar').click();
  // o Painel volta para "Iniciar" (o de hoje já foi feito) e o movimento está na aba Movimentos
  await expect(page.getByTestId('hoje-feito')).toBeVisible();
  await page.getByTestId('ir-movimentos').click();
  await page.getByTestId('item-movimento').first().click();
  await expect(page.getByTestId('detalhe-movimento')).toContainText('Fechado');

  // outro operador (não iniciou nem fechou): só consulta
  const outroLogin = ['joana', 'pedro'].find((l) => !abridor.startsWith(l))!;
  const outro = await novaSessao(browser, outroLogin);
  await outro.goto(`/movimentos/${movId}`);
  await expect(outro.getByTestId('so-leitura')).toBeVisible();
  await expect(outro.getByTestId('btn-reabrir-plantao')).toHaveCount(0);
  await outro.context().close();

  // marcos (fechou) reabre: o movimento volta para o Painel
  await page.getByTestId('btn-reabrir-plantao').click();
  await expect(page.getByTestId('confirmar-reabrir')).toBeDisabled();
  await page.getByRole('button', { name: 'Corrigir um lançamento' }).click();
  await page.getByTestId('confirmar-reabrir').click();
  await expect(page.getByTestId('toast').last()).toContainText('reaberto');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('cabecalho-movimento')).toContainText('Aberto');
  await expect(page.getByTestId('quadro')).toBeVisible();

  // reaberto: corrige um lançamento que já tinha mandado
  await page.goto('/meus');
  const lista = page.getByTestId('meus-lista');
  await expect(lista).toBeVisible();
  await lista.getByRole('button', { name: 'Corrigir' }).first().click();
  await page.getByTestId('btn-corrigir').click();
  await page.getByTestId('corrigir-diesel').fill('77');
  await page.getByTestId('salvar-correcao').click();
  await expect(page.getByTestId('toast').last()).toContainText(/corrig/i);
  await expect(lista).toContainText('77');
});
