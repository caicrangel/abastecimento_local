import { randomUUID } from 'node:crypto';
import { entrar, expect, FOTO, garantirMovimento, novaSessao, test } from './apoio';

interface Pend { veiculo_id: string; numero_ordem: string; ultima_roleta: number | null; rodizio: { devidos: Record<string, string> } | null }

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

    // painel: os veículos de hoje saem da grade e ficam destacados em cima (sem repetir)
    await page.goto('/');
    const destaque = page.getByTestId('quadro-rodizio');
    await expect(destaque).toContainText('Conferir água: veículos de hoje');
    await expect(destaque.locator(`[data-numero="${doDia.numero_ordem}"]`)).toBeVisible();
    await expect(page.locator(`[data-numero="${doDia.numero_ordem}"]`)).toHaveCount(1);
    await expect(destaque.locator(`[data-numero="${fora.numero_ordem}"]`)).toHaveCount(0);
    // lançado (com a água conferida): volta para a grade, verde
    const outroDoDia = pend.filter((p) => p.rodizio?.devidos.conferir_agua).find((p) => p.veiculo_id !== doDia.veiculo_id)!;
    const r = await page.request.post('/api/abastecimentos', {
      headers: { 'idempotency-key': randomUUID() },
      multipart: {
        veiculo_id: outroDoDia.veiculo_id, roleta: String((outroDoDia.ultima_roleta ?? 100000) + 50), arla_l: '0', diesel_l: '40',
        extras: JSON.stringify({ conferir_agua: 'sim' }),
        foto: { name: 'f.jpg', mimeType: 'image/jpeg', buffer: FOTO },
      },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
    await page.reload();
    await expect(destaque.locator(`[data-numero="${outroDoDia.numero_ordem}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-numero="${outroDoDia.numero_ordem}"]`)).toHaveAttribute('data-situacao', 'ABASTECIDO');

    // respondeu "Não" (ex.: esperar esfriar): continua em cima, em azul, até voltar e marcar "Sim"
    const depois = pend.filter((p) => p.rodizio?.devidos.conferir_agua).find((p) => ![doDia.veiculo_id, outroDoDia.veiculo_id].includes(p.veiculo_id))!;
    const rn = await page.request.post('/api/abastecimentos', {
      headers: { 'idempotency-key': randomUUID() },
      multipart: {
        veiculo_id: depois.veiculo_id, roleta: String((depois.ultima_roleta ?? 100000) + 50), arla_l: '0', diesel_l: '40',
        extras: JSON.stringify({ conferir_agua: 'nao' }),
        foto: { name: 'f.jpg', mimeType: 'image/jpeg', buffer: FOTO },
      },
    });
    expect(rn.ok(), await rn.text()).toBeTruthy();
    await page.goto(`/lancar?veiculo=${doDia.veiculo_id}`);
    await page.getByTestId('campo-extra-conferir_agua').getByRole('button', { name: 'Não' }).click();
    await expect(page.getByTestId('aviso-pendente-conferir_agua')).toBeVisible();
    await page.goto('/');
    const celula = page.getByTestId('rodizio-aguardando').locator(`[data-numero="${depois.numero_ordem}"]`);
    await expect(celula).toHaveAttribute('data-conferir', 'true');
    await expect(page.locator(`[data-numero="${depois.numero_ordem}"]`)).toHaveCount(1);
    await celula.click();
    await page.getByTestId('conferir-sim-conferir_agua').click();
    await expect(page.getByTestId('rodizio-aguardando')).toHaveCount(0);
    await expect(page.locator(`[data-numero="${depois.numero_ordem}"]`)).toHaveAttribute('data-situacao', 'ABASTECIDO');
    await expect(destaque.locator(`[data-numero="${depois.numero_ordem}"]`)).toHaveCount(0);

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
