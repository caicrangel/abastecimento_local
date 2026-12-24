import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import ExcelJS from 'exceljs';
import { randomUUID } from 'node:crypto';
import { criarUsuario, criarVeiculos, entrar, fotoJpeg, lancar, limparBanco, multipart, novoApp, prisma } from './helpers';
import { abrirMovimento } from '../src/services/movimentos';
import { dataDB } from '../src/lib/util';
import { diaDaSemana, slotDoDia, somarDias } from '@cbh/shared';
import { invalidarConfig } from '../src/lib/config';
import { rodizioDoMovimento } from '../src/services/rodizio';

let app: FastifyInstance;
let admin: string;
let marcos: string;
let joana: string;
let motivoId: string;

beforeAll(async () => {
  app = await novoApp();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await limparBanco();
  await criarUsuario('admin', 'ADMIN', { nome: 'Admin' });
  await criarUsuario('marcos', 'ABASTECEDOR', { nome: 'Marcos' });
  await criarUsuario('joana', 'ABASTECEDOR', { nome: 'Joana' });
  admin = (await entrar(app, 'admin')).cookie;
  marcos = (await entrar(app, 'marcos')).cookie;
  joana = (await entrar(app, 'joana')).cookie;
  motivoId = (await prisma.motivos_nao_abastecimento.findFirstOrThrow({ where: { descricao: 'Manutenção' } })).id;
});

const get = (url: string, cookie: string) => app.inject({ method: 'GET', url, headers: { cookie } });
const post = (url: string, cookie: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: { cookie }, payload });
const patch = (url: string, cookie: string, payload: object) => app.inject({ method: 'PATCH', url, headers: { cookie }, payload });

async function abrir(cookie = marcos) {
  const r = await post('/api/movimentos/abrir', cookie);
  expect(r.statusCode).toBe(201);
  return r.json() as { id: string };
}

describe('autenticação e permissões', () => {
  it('sair encerra a sessão no servidor; o cookie antigo não vale mais', async () => {
    const s = (await entrar(app, 'marcos')).cookie;
    expect((await get('/api/auth/me', s)).statusCode).toBe(200);
    const r = await post('/api/auth/logout', s);
    expect(r.statusCode).toBe(200);
    expect(String(r.headers['set-cookie'])).toMatch(/cbh_sessao=;/);
    expect((await get('/api/auth/me', s)).statusCode).toBe(401);
    expect((await get('/api/movimentos/atual', s)).statusCode).toBe(401);
  });

  it('entrar de novo descarta a sessão anterior do aparelho; trocar a senha derruba as outras', async () => {
    const a = (await entrar(app, 'joana')).cookie;
    const b = (await app.inject({ method: 'POST', url: '/api/auth/login', headers: { cookie: a }, payload: { login: 'joana', senha: 'senha123' } })).cookies.find((c) => c.name === 'cbh_sessao')!;
    expect((await get('/api/auth/me', a)).statusCode).toBe(401);
    const cookieB = `cbh_sessao=${b.value}`;
    const outroAparelho = (await entrar(app, 'joana')).cookie;
    const t = await post('/api/auth/trocar-senha', cookieB, { senha_atual: 'senha123', nova_senha: 'nova-senha-1' });
    expect(t.statusCode, t.body).toBe(200);
    expect((await get('/api/auth/me', cookieB)).statusCode).toBe(200);
    expect((await get('/api/auth/me', outroAparelho)).statusCode).toBe(401);
  });

  it('recusa pedido que muda dados vindo de outro site; página e API não ficam em cache', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/movimentos/abrir', headers: { cookie: marcos, origin: 'http://site-malicioso.example', host: 'localhost:3000' } });
    expect(r.statusCode).toBe(403);
    expect(r.json().erro).toBe('ORIGEM_INVALIDA');
    const ok = await app.inject({ method: 'POST', url: '/api/movimentos/abrir', headers: { cookie: marcos, origin: 'http://localhost:3000', host: 'localhost:3000' } });
    expect(ok.statusCode).toBe(201);
    const me = await get('/api/auth/me', marcos);
    expect(me.headers['cache-control']).toBe('no-store');
    expect(me.headers['x-frame-options']).toBe('DENY');
    expect(me.headers['permissions-policy']).toContain('camera=(self)');
  });

  it('conferente: consulta movimentos, lançamentos e relatórios; não altera nada', async () => {
    await criarUsuario('carla', 'CONFERENTE', { nome: 'Carla' });
    const carla = (await entrar(app, 'carla')).cookie;
    const [v] = await criarVeiculos(1);
    const m = await abrir();
    const l = (await lancar(app, marcos, { veiculo_id: v.id, roleta: 1, arla_l: 0, diesel_l: 50 })).json();
    // consulta
    const lista = await get('/api/movimentos', carla);
    expect(lista.statusCode, lista.body).toBe(200);
    expect(lista.json()[0]).toMatchObject({ id: m.id, abastecidos: 1, diesel_l: 50 });
    expect((await get(`/api/movimentos/${m.id}`, carla)).statusCode).toBe(200);
    expect((await get(`/api/abastecimentos/${l.id}`, carla)).statusCode).toBe(200);
    expect((await get(`/api/fotos/${l.id}`, carla)).statusCode).toBe(200);
    expect((await get('/api/relatorios/R2?formato=csv', carla)).statusCode).toBe(200);
    expect((await get('/api/usuarios/nomes', carla)).statusCode).toBe(200);
    // não vê o que é só do admin
    expect((await get('/api/usuarios', carla)).statusCode).toBe(403);
    expect((await get('/api/configuracoes', carla)).statusCode).toBe(403);
    // não altera nada
    expect((await post(`/api/movimentos/${m.id}/fechar`, carla)).statusCode).toBe(403);
    expect((await post('/api/movimentos/abrir', carla)).statusCode).toBe(403);
    expect((await patch(`/api/abastecimentos/${l.id}`, carla, { diesel_l: 10, justificativa: 'x' })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/api/movimentos/${m.id}`, headers: { cookie: carla }, payload: { justificativa: 'teste' } })).statusCode).toBe(403);
    expect((await lancar(app, carla, { veiculo_id: v.id, roleta: 2, arla_l: 0, diesel_l: 50 })).statusCode).toBe(403);
    // sair e trocar a própria senha continuam valendo
    expect((await post('/api/auth/trocar-senha', carla, { senha_atual: 'senha123', nova_senha: 'nova-senha-1' })).statusCode).toBe(200);
    expect((await post('/api/auth/logout', carla)).statusCode).toBe(200);
  });

  it('lista de movimentos filtra por período, situação e operador', async () => {
    const u = await prisma.usuarios.findUniqueOrThrow({ where: { login: 'marcos' } });
    const j = await prisma.usuarios.findUniqueOrThrow({ where: { login: 'joana' } });
    const criar = (data: string, por: string, status: 'ABERTO' | 'FECHADO') =>
      prisma.movimentos.create({ data: { data_referencia: dataDB(data), status, aberto_em: new Date(`${data}T21:00:00Z`), aberto_por: por, ...(status === 'FECHADO' ? { fechado_por: por, fechado_em: new Date(`${data}T23:00:00Z`) } : {}) } });
    await criar('2026-02-01', u.id, 'FECHADO');
    await criar('2026-02-02', j.id, 'FECHADO');
    await criar('2026-02-03', j.id, 'ABERTO');
    const ids = async (qs: string) => (await get(`/api/movimentos?${qs}`, admin)).json().map((m: { data_referencia: string }) => m.data_referencia);
    expect(await ids('de=2026-02-01&ate=2026-02-28')).toEqual(['2026-02-03', '2026-02-02', '2026-02-01']);
    expect(await ids('de=2026-02-02&ate=2026-02-02')).toEqual(['2026-02-02']);
    expect(await ids('status=ABERTO')).toEqual(['2026-02-03']);
    expect(await ids(`usuario=${u.id}`)).toEqual(['2026-02-01']);
    expect((await get('/api/movimentos?de=ontem', admin)).statusCode).toBe(400);
    // com hora: os movimentos INICIADOS na janela (abertos às 21:00Z = 18:00 em São Paulo)
    expect(await ids('de=2026-02-01T17:00&ate=2026-02-02T05:00')).toEqual(['2026-02-01']);
    expect(await ids('de=2026-02-01T19:00&ate=2026-02-02T19:00')).toEqual(['2026-02-02']);
    expect(await ids('de=2026-02-01T17:00&ate=2026-02-03T23:59')).toEqual(['2026-02-03', '2026-02-02', '2026-02-01']);
    // relatórios aceitam o mesmo filtro
    const r1 = (await get('/api/relatorios/R1?de=2026-02-02T17:00&ate=2026-02-03T05:00', admin)).json();
    expect(r1.linhas.map((l: { data: string }) => l.data)).toEqual(['2026-02-02']);
    expect(r1.titulo).toContain('02/02/2026 17:00 a 03/02/2026 05:00');
    expect((await get('/api/relatorios/R2?de=2026-02-02T17:00&ate=2026-02-03T05:00&formato=xlsx', admin)).headers['content-disposition']).toContain('T17h00');
  });

  it('login errado, inativo e rate limit', async () => {
    expect((await entrar(app, 'admin', 'errada')).res.statusCode).toBe(401);
    await criarUsuario('inativo', 'ABASTECEDOR', { ativo: false });
    const r = await entrar(app, 'inativo');
    expect(r.res.statusCode).toBe(403);
    expect(r.res.json().erro).toBe('USUARIO_INATIVO');
    for (let i = 0; i < 4; i++) await entrar(app, 'joana', 'x');
    expect((await entrar(app, 'joana', 'x')).res.statusCode).toBe(401);
    expect((await entrar(app, 'joana', 'x')).res.json().erro).toBe('MUITAS_TENTATIVAS');
  });

  it('abastecedor recebe 403 nas rotas de admin', async () => {
    for (const url of ['/api/usuarios', '/api/dashboard', '/api/configuracoes', '/api/relatorios/R1', '/api/movimentos']) {
      const r = await get(url, marcos);
      expect(r.statusCode, url).toBe(403);
      expect(r.json().erro).toBe('SEM_PERMISSAO');
    }
    expect((await post('/api/veiculos', marcos, {})).statusCode).toBe(403);
    expect((await get('/api/usuarios', admin)).statusCode).toBe(200);
    expect((await get('/api/usuarios', '')).statusCode).toBe(401);
  });

  it('senha provisória obriga a troca antes de qualquer outra rota', async () => {
    await criarUsuario('novo', 'ABASTECEDOR', { trocar: true });
    const { cookie } = await entrar(app, 'novo');
    const r = await get('/api/movimentos/atual', cookie);
    expect(r.statusCode).toBe(403);
    expect(r.json().erro).toBe('TROCAR_SENHA');
    expect((await get('/api/auth/me', cookie)).statusCode).toBe(200);
    expect((await post('/api/auth/trocar-senha', cookie, { senha_atual: 'senha123', nova_senha: 'nova-senha' })).statusCode).toBe(200);
    expect((await get('/api/movimentos/atual', cookie)).statusCode).toBe(200);
  });

  it('inativar usuário derruba a sessão na hora', async () => {
    const u = await prisma.usuarios.findUniqueOrThrow({ where: { login: 'joana' } });
    expect((await patch(`/api/usuarios/${u.id}`, admin, { ativo: false })).statusCode).toBe(200);
    expect((await get('/api/movimentos/atual', joana)).statusCode).toBe(401);
  });

  it('admin cria abastecedor e reseta senha', async () => {
    const r = await post('/api/usuarios', admin, { nome: 'Pedro', login: 'Pedro', senha: '123456', perfil: 'ABASTECEDOR' });
    expect(r.statusCode).toBe(201);
    expect(r.json().login).toBe('pedro');
    const s = await post(`/api/usuarios/${r.json().id}/resetar-senha`, admin);
    expect(s.json().senha_provisoria).toHaveLength(8);
  });
});

describe('veículos e importação CSV', () => {
  it('prévia e confirmação', async () => {
    const csv = [
      'numero_ordem;placa;tipo;modelo;tanque_diesel_l;tanque_arla_l;usa_roleta;usa_arla;abastecimento_diario_obrigatorio;controla_pendencia;ativo',
      '30101;ABC1D23;ONIBUS;Marcopolo Torino · MB OF-1721;300;40;S;S;N;S;S',
      '30106;;ONIBUS;Marcopolo Viale BRT · Volvo B340M;600;60;S;S;S;S;S',
      '90010;;MAQUINA;Gerador 180 kVA;200;;N;N;N;N;S',
      '99999;;CARRO;x;abc;;S;S;S;S;S',
    ].join('\n');
    const p = await post('/api/veiculos/importar?confirmar=false', admin, { csv });
    expect(p.statusCode).toBe(200);
    expect(p.json().resumo).toMatchObject({ novas: 3, erros: 1 });
    expect((await post('/api/veiculos/importar?confirmar=true', admin, { csv })).statusCode).toBe(400);
    const ok = await post('/api/veiculos/importar?confirmar=true', admin, { csv: csv.split('\n').slice(0, 4).join('\n') });
    expect(ok.json().resumo.novas).toBe(3);
    const lista = (await get('/api/veiculos', admin)).json();
    expect(lista.map((v: { numero_ordem: string }) => v.numero_ordem)).toEqual(['30101', '30106', '90010']);
    const de2 = await post('/api/veiculos/importar?confirmar=false', admin, { csv: csv.split('\n').slice(0, 2).join('\n').replace(';300;', ';310;') });
    expect(de2.json().resumo.atualizadas).toBe(1);
  });
});

describe('planilha modelo de veículos', () => {
  it('baixa o modelo, preenche e importa na hora (linhas com erro ficam de fora)', async () => {
    const r = await get('/api/veiculos/planilha', admin);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('spreadsheetml');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.rawPayload as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Veículos')!;
    expect(ws.getRow(1).getCell(1).value).toBe('Nº de ordem');
    ws.addRow(['31001', 'Ônibus', 'abc1d23', 'Caio Apache', 300, 40.5, 'S', 'S', '', 'S', 'S']);
    ws.addRow(['31002', 'Máquina', '', 'Gerador', 80]);
    ws.addRow(['31003', 'Carro', '', '', 100]);
    ws.addRow(['31004', 'Ônibus', '', '', '']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const b = '----cbhplanilha';
    const payload = Buffer.concat([
      Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="arquivo"; filename="frota.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`),
      buf,
      Buffer.from(`\r\n--${b}--\r\n`),
    ]);
    const imp = await app.inject({ method: 'POST', url: '/api/veiculos/importar?confirmar=true&parcial=true', headers: { cookie: admin, 'content-type': `multipart/form-data; boundary=${b}` }, payload });
    expect(imp.statusCode).toBe(200);
    expect(imp.json().resumo).toMatchObject({ novas: 2, erros: 2 });
    expect(imp.json().linhas.filter((l: { status: string }) => l.status === 'erro').map((l: { linha: number }) => l.linha)).toEqual([4, 5]);
    const lista = (await get('/api/veiculos?ativo=todos', admin)).json() as { numero_ordem: string; placa: string; tanque_arla_l: number; tipo: string; usa_roleta: boolean; controla_pendencia: boolean }[];
    const v1 = lista.find((v) => v.numero_ordem === '31001')!;
    expect(v1).toMatchObject({ placa: 'ABC1D23', tanque_arla_l: 40.5, tipo: 'ONIBUS' });
    const v2 = lista.find((v) => v.numero_ordem === '31002')!;
    expect(v2).toMatchObject({ tipo: 'MAQUINA', usa_roleta: false, controla_pendencia: false });
    // planilha com a frota atual volta no mesmo formato
    const frota = await get('/api/veiculos/planilha?frota=1', admin);
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(frota.rawPayload as unknown as ArrayBuffer);
    expect(wb2.getWorksheet('Veículos')!.rowCount).toBe(3);
  });
});

describe('movimento e lançamento', () => {
  it('abre com todos PENDENTE, não abre duas vezes', async () => {
    await criarVeiculos(5);
    const m = await abrir();
    const e = (await get('/api/movimentos/atual', marcos)).json();
    expect(e.movimento.id).toBe(m.id);
    expect(e.quadro.resumo).toMatchObject({ total: 5, pendentes: 5, abastecidos: 0 });
    expect(e.quadro.itens.every((i: { situacao: string }) => i.situacao === 'PENDENTE')).toBe(true);
    expect((await post('/api/movimentos/abrir', joana)).json().erro).toBe('MOVIMENTO_JA_ABERTO');
  });

  it('o movimento pertence ao dia em que foi aberto (sem horário)', async () => {
    await criarVeiculos(1);
    const u = await prisma.usuarios.findUniqueOrThrow({ where: { login: 'marcos' } });
    const m = await abrirMovimento(u.id, new Date('2026-12-07T17:00:00-03:00'));
    expect(m.data_referencia.toISOString().slice(0, 10)).toBe('2026-12-07');
  });

  it('lança, idempotência e conflito entre dois aparelhos', async () => {
    const [v] = await criarVeiculos(2);
    await abrir();
    const chave = randomUUID();
    const r1 = await lancar(app, marcos, { veiculo_id: v.id, roleta: 1000, arla_l: '10', diesel_l: '150,5' }, chave);
    expect(r1.statusCode, r1.body).toBe(201);
    expect(r1.json().diesel_l).toBe(150.5);
    // reenvio com o mesmo uuid não duplica
    const r2 = await lancar(app, marcos, { veiculo_id: v.id, roleta: 1000, arla_l: '10', diesel_l: '150,5' }, chave);
    expect(r2.statusCode).toBe(200);
    expect(r2.json().id).toBe(r1.json().id);
    expect(await prisma.abastecimentos.count()).toBe(1);
    // outro aparelho
    const r3 = await lancar(app, joana, { veiculo_id: v.id, roleta: 1000, arla_l: '0', diesel_l: '100' });
    expect(r3.statusCode).toBe(409);
    expect(r3.json().erro).toBe('VEICULO_JA_LANCADO');
    expect(r3.json().mensagem).toMatch(/^Veículo 30101 já lançado por Marcos às \d{2}:\d{2}$/);
    // some da lista de pendentes
    const pend = (await get('/api/lancamento/pendentes', joana)).json();
    expect(pend.veiculos.map((x: { numero_ordem: string }) => x.numero_ordem)).toEqual(['30102']);
  });

  it('valida volumes, roleta e foto', async () => {
    const [v] = await criarVeiculos(1);
    await abrir();
    expect((await lancar(app, marcos, { veiculo_id: v.id, roleta: 1, arla_l: 0, diesel_l: 301 })).json().erro).toBe('VALIDACAO');
    expect((await lancar(app, marcos, { veiculo_id: v.id, roleta: 1, arla_l: 41, diesel_l: 100 })).json().erro).toBe('VALIDACAO');
    expect((await lancar(app, marcos, { veiculo_id: v.id, arla_l: 0, diesel_l: 100 })).json().erro).toBe('ROLETA_OBRIGATORIA');
    const alto = await lancar(app, marcos, { veiculo_id: v.id, roleta_nao_lida_motivo: 'Visor apagado', arla_l: 0, diesel_l: 290 });
    expect(alto.statusCode).toBe(201);
    expect(alto.json().flags).toEqual(expect.arrayContaining(['DIESEL_ALTO', 'ROLETA_NAO_LIDA']));
  });

  it('roleta menor exige confirmação e Δ usa leitura de movimento não abastecido', async () => {
    const [v] = await criarVeiculos(1);
    const u = await prisma.usuarios.findUniqueOrThrow({ where: { login: 'marcos' } });
    // movimento anterior em que o veículo NÃO foi abastecido mas teve leitura
    const ant = await prisma.movimentos.create({ data: { data_referencia: dataDB('2026-01-10'), status: 'FECHADO', aberto_em: new Date('2026-01-10T21:00:00Z'), aberto_por: u.id } });
    await prisma.movimento_veiculos.create({ data: { movimento_id: ant.id, veiculo_id: v.id, situacao: 'NAO_ABASTECIDO', motivo_id: motivoId, ciencia_por: u.id, ciencia_em: new Date(), roleta: 5000n } });
    await abrir();
    const menor = await lancar(app, marcos, { veiculo_id: v.id, roleta: 4000, arla_l: 0, diesel_l: 100 });
    expect(menor.statusCode).toBe(422);
    expect(menor.json().erro).toBe('ROLETA_CONFIRMAR');
    const ok = await lancar(app, marcos, { veiculo_id: v.id, roleta: 5300, arla_l: 0, diesel_l: 100 });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ roleta: 5300, roleta_anterior: 5000, passageiros: 300 });
  });
});

describe('NÃO ABASTECIDO, lote e fechamento', () => {
  it('marcação: motivo, ciência e roleta obrigatórios; observação opcional', async () => {
    const [v] = await criarVeiculos(1, { tanque: 600, diario: true });
    const m = await abrir();
    const url = `/api/movimentos/${m.id}/veiculos/${v.id}`;
    expect((await patch(url, marcos, { situacao: 'NAO_ABASTECIDO', motivo_id: motivoId, roleta: 10 })).json().erro).toBe('CIENCIA_OBRIGATORIA');
    expect((await patch(url, marcos, { situacao: 'NAO_ABASTECIDO', ciencia: true, roleta: 10 })).json().erro).toBe('VALIDACAO');
    expect((await patch(url, marcos, { situacao: 'NAO_ABASTECIDO', motivo_id: motivoId, ciencia: true })).statusCode).toBe(422);
    expect((await patch(url, marcos, { situacao: 'NAO_ABASTECIDO', motivo_id: motivoId, ciencia: true })).json().erro).toBe('ROLETA_OBRIGATORIA');
    const ok = await patch(url, marcos, { situacao: 'NAO_ABASTECIDO', motivo_id: motivoId, ciencia: true, roleta: 10 });
    expect(ok.statusCode, ok.body).toBe(200);
    const mv = await prisma.movimento_veiculos.findFirstOrThrow({ where: { veiculo_id: v.id } });
    expect(mv.ciencia_texto).toBe('Estou ciente de que o 30101 não foi abastecido neste movimento');
    expect((await patch(url, joana, { situacao: 'NAO_ABASTECIDO', motivo_id: motivoId, ciencia: true, roleta: 10 })).json().erro).toBe('VEICULO_JA_CONFERIDO');
  });

  it('desfazer: abastecedor só a própria e dentro da janela', async () => {
    const [v] = await criarVeiculos(1);
    const m = await abrir();
    const url = `/api/movimentos/${m.id}/veiculos/${v.id}`;
    await patch(url, marcos, { situacao: 'NAO_ABASTECIDO', motivo_id: motivoId, ciencia: true, roleta: 1 });
    expect((await patch(url, joana, { situacao: 'PENDENTE' })).statusCode).toBe(403);
    await prisma.movimento_veiculos.updateMany({ data: { ciencia_em: new Date(Date.now() - 11 * 60_000) } });
    // passada a janela só vale o "corrige durante o plantão" (testado no fechamento); desligado, expira
    await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { abastecedor_corrige_no_plantao: false } });
    const r = await patch(url, marcos, { situacao: 'PENDENTE' });
    expect(r.json().erro).toBe('JANELA_CORRECAO_EXPIRADA');
    expect((await patch(url, admin, { situacao: 'PENDENTE' })).statusCode).toBe(200);
  });

  it('chegou depois: NÃO ABASTECIDO pode ser lançado e vira ABASTECIDO', async () => {
    const [v] = await criarVeiculos(1);
    const m = await abrir();
    await patch(`/api/movimentos/${m.id}/veiculos/${v.id}`, marcos, { situacao: 'NAO_ABASTECIDO', motivo_id: motivoId, ciencia: true, roleta: 100 });
    const r = await lancar(app, joana, { veiculo_id: v.id, roleta: 120, arla_l: 5, diesel_l: 100 });
    expect(r.statusCode, r.body).toBe(201);
    const mv = await prisma.movimento_veiculos.findFirstOrThrow({ where: { veiculo_id: v.id } });
    expect(mv.situacao).toBe('ABASTECIDO');
    expect(Number(mv.roleta)).toBe(120);
    const aud = await prisma.auditoria.findMany({ where: { acao: { in: ['CHEGOU_DEPOIS', 'ROLETA_ALTERADA'] } } });
    expect(aud).toHaveLength(2);
  });

  it('lote: mesmo lote_id, ignora já conferidos, recusa item sem roleta', async () => {
    const vs = await criarVeiculos(6);
    const m = await abrir();
    await lancar(app, marcos, { veiculo_id: vs[0].id, roleta: 1, arla_l: 0, diesel_l: 50 });
    const url = `/api/movimentos/${m.id}/nao-abastecidos`;
    const semRoleta = await post(url, marcos, { itens: [{ veiculo_id: vs[1].id, roleta: 5 }, { veiculo_id: vs[2].id }], motivo_id: motivoId, ciencia: true });
    expect(semRoleta.statusCode).toBe(422);
    expect(semRoleta.json().faltando).toHaveLength(1);
    const r = await post(url, marcos, {
      itens: [vs[0], vs[1], vs[2], vs[3], vs[4]].map((v, i) => ({ veiculo_id: v.id, roleta: 100 + i })),
      motivo_id: motivoId,
      ciencia: true,
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().marcados).toHaveLength(4);
    expect(r.json().ignorados).toEqual([expect.objectContaining({ numero_ordem: '30101', motivo: 'JA_CONFERIDO' })]);
    const lotes = await prisma.movimento_veiculos.findMany({ where: { lote_id: r.json().lote_id } });
    expect(lotes).toHaveLength(4);
  });

  it('fecha só com a frota conferida', async () => {
    const vs = await criarVeiculos(3);
    const m = await abrir();
    await lancar(app, marcos, { veiculo_id: vs[0].id, roleta: 1, arla_l: 0, diesel_l: 50 });
    const f1 = await post(`/api/movimentos/${m.id}/fechar`, marcos);
    expect(f1.statusCode).toBe(409);
    expect(f1.json().erro).toBe('PENDENTES_SEM_CONFERENCIA');
    expect(f1.json().pendentes.map((p: { numero_ordem: string }) => p.numero_ordem)).toEqual(['30102', '30103']);
    await post(`/api/movimentos/${m.id}/nao-abastecidos`, joana, { itens: [{ veiculo_id: vs[1].id, roleta: 3 }, { veiculo_id: vs[2].id, roleta: 4 }], motivo_id: motivoId, ciencia: true });
    const f2 = await post(`/api/movimentos/${m.id}/fechar`, marcos);
    expect(f2.statusCode, f2.body).toBe(200);
    expect(f2.json().status).toBe('FECHADO');
    expect((await lancar(app, marcos, { veiculo_id: vs[1].id, roleta: 5, arla_l: 0, diesel_l: 50 })).json().erro).toBe('SEM_MOVIMENTO_ABERTO');
    // abrir de novo no mesmo dia: já fechado
    expect((await post('/api/movimentos/abrir', marcos)).json().erro).toBe('MOVIMENTO_JA_FECHADO');
    // fechado: sai do Painel (que volta a "Iniciar") e vai para a aba Movimentos
    const est = (await get('/api/movimentos/atual', marcos)).json();
    expect(est.movimento).toBeNull();
    expect(est.pode_abrir).toBe(false); // o de hoje já foi feito
    expect(est.hoje_feito).toMatchObject({ id: m.id, fechado_por_nome: 'Marcos' });
    const fechados = (await get('/api/movimentos/fechados', marcos)).json();
    expect(fechados[0]).toMatchObject({ id: m.id, meu: true, pode_reabrir: true });
    // joana não iniciou nem fechou: não reabre
    expect((await get('/api/movimentos/fechados', joana)).json()[0]).toMatchObject({ meu: false, pode_reabrir: false });
    expect((await post(`/api/movimentos/${m.id}/reabrir`, joana, { justificativa: 'quero' })).json().erro).toBe('SEM_PERMISSAO');
    // o detalhe (quadro) abre para qualquer perfil, só leitura
    expect((await get(`/api/movimentos/${m.id}`, joana)).json().quadro.itens).toHaveLength(3);
    // marcos (iniciou e fechou) reabre, com motivo (vai para a auditoria)
    expect((await post(`/api/movimentos/${m.id}/reabrir`, marcos, { justificativa: '' })).statusCode).toBe(400);
    const r1 = await post(`/api/movimentos/${m.id}/reabrir`, marcos, { justificativa: 'Corrigir um lançamento' });
    expect(r1.statusCode, r1.body).toBe(200);
    expect(r1.json().status).toBe('ABERTO');
    const aud = await prisma.auditoria.findFirst({ where: { entidade: 'movimento', acao: 'REABRIR' }, orderBy: { em: 'desc' } });
    expect(aud?.justificativa).toBe('Corrigir um lançamento');
    // reaberto: corrige o que já mandou, mesmo passada a janela de minutos (vale o plantão inteiro)
    expect((await get('/api/movimentos/atual', marcos)).json().corrige_no_plantao).toBe(true);
    const lanc = await prisma.abastecimentos.findFirstOrThrow({ where: { movimento_id: m.id } });
    const duasHoras = new Date(Date.now() - 2 * 3600_000);
    await prisma.abastecimentos.update({ where: { id: lanc.id }, data: { registrado_em: duasHoras } });
    await prisma.movimento_veiculos.updateMany({ where: { movimento_id: m.id, situacao: 'NAO_ABASTECIDO' }, data: { ciencia_em: duasHoras } });
    const c1 = await patch(`/api/abastecimentos/${lanc.id}`, marcos, { diesel_l: 62 });
    expect(c1.statusCode, c1.body).toBe(200);
    expect(c1.json().diesel_l).toBe(62);
    // só os próprios: marcos não desfaz a marcação da joana; joana desfaz a dela
    expect((await patch(`/api/movimentos/${m.id}/veiculos/${vs[1].id}`, marcos, { situacao: 'PENDENTE' })).statusCode).toBe(403);
    expect((await patch(`/api/movimentos/${m.id}/veiculos/${vs[1].id}`, joana, { situacao: 'PENDENTE' })).statusCode).toBe(200);
    const re = await patch(`/api/movimentos/${m.id}/veiculos/${vs[1].id}`, joana, { situacao: 'NAO_ABASTECIDO', roleta: 3, motivo_id: motivoId, ciencia: true });
    expect(re.statusCode, re.body).toBe(200);
    // com a opção desligada, volta a valer só a janela de minutos
    await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { abastecedor_corrige_no_plantao: false } });
    expect((await get('/api/movimentos/atual', marcos)).json().corrige_no_plantao).toBe(false);
    expect((await patch(`/api/abastecimentos/${lanc.id}`, marcos, { diesel_l: 63 })).json().erro).toBe('JANELA_CORRECAO_EXPIRADA');
    await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { abastecedor_corrige_no_plantao: true } });
    expect((await post(`/api/movimentos/${m.id}/fechar`, marcos)).statusCode).toBe(200);

    // plantão já terminou (movimento de outro dia): só o admin
    const u = await prisma.usuarios.findUniqueOrThrow({ where: { login: 'marcos' } });
    const antigo = await prisma.movimentos.create({ data: { data_referencia: dataDB('2026-01-04'), status: 'FECHADO', aberto_em: new Date('2026-01-04T21:00:00Z'), aberto_por: u.id, fechado_em: new Date('2026-01-05T08:00:00Z') } });
    const r2 = await post(`/api/movimentos/${antigo.id}/reabrir`, marcos, { justificativa: 'teste' });
    expect(r2.statusCode).toBe(403);
    expect(r2.json().erro).toBe('FORA_DO_PLANTAO');

    // opção desligada em Configurações: abastecedor não reabre nem o do plantão
    expect((await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { abastecedor_reabre_no_plantao: false } })).statusCode).toBe(200);
    expect((await get('/api/movimentos/fechados', marcos)).json()[0].pode_reabrir).toBe(false);
    const r3 = await post(`/api/movimentos/${m.id}/reabrir`, marcos, { justificativa: 'teste' });
    expect(r3.json().erro).toBe('SEM_PERMISSAO');
    // admin reabre qualquer um, com justificativa
    expect((await post(`/api/movimentos/${m.id}/reabrir`, admin, { justificativa: 'Faltou lançar o 30102' })).statusCode).toBe(200);
  });

  it('cancelar movimento aberto por engano: só quem iniciou e só sem nenhum veículo preenchido', async () => {
    const [v] = await criarVeiculos(2);
    const m = await abrir(marcos);
    expect((await get('/api/movimentos/atual', marcos)).json().pode_cancelar).toBe(true);
    expect((await get('/api/movimentos/atual', joana)).json().pode_cancelar).toBe(false);
    expect((await post(`/api/movimentos/${m.id}/cancelar`, joana)).json().erro).toBe('SEM_PERMISSAO');
    const r = await post(`/api/movimentos/${m.id}/cancelar`, marcos);
    expect(r.statusCode, r.body).toBe(200);
    expect(await prisma.movimentos.findUnique({ where: { id: m.id } })).toBeNull();
    expect(await prisma.auditoria.findFirst({ where: { entidade_id: m.id, acao: 'CANCELAR' } })).not.toBeNull();
    expect((await get('/api/movimentos/atual', marcos)).json()).toMatchObject({ movimento: null, pode_abrir: true });
    // com um veículo preenchido, não cancela mais
    const m2 = await abrir(marcos);
    await lancar(app, marcos, { veiculo_id: v.id, roleta: 1, arla_l: 0, diesel_l: 50 });
    expect((await get('/api/movimentos/atual', marcos)).json().pode_cancelar).toBe(false);
    expect((await post(`/api/movimentos/${m2.id}/cancelar`, marcos)).json().erro).toBe('MOVIMENTO_COM_DADOS');
    expect((await post(`/api/movimentos/${m2.id}/cancelar`, admin)).json().erro).toBe('MOVIMENTO_COM_DADOS');
  });

  it('passa da meia-noite e de um operador para o outro: só fecha com tudo conferido; depois abre o de hoje', async () => {
    const [v] = await criarVeiculos(1);
    const u = await prisma.usuarios.findUniqueOrThrow({ where: { login: 'marcos' } });
    // marcos abriu no dia 05/01 às 17:00 e não fechou
    const ontem = await abrirMovimento(u.id, new Date('2026-01-05T17:00:00-03:00'));
    // joana chega: não abre outro, continua no mesmo
    const r = await post('/api/movimentos/abrir', joana);
    expect(r.json().erro).toBe('MOVIMENTO_JA_ABERTO');
    expect(r.json().data_referencia).toBe('2026-01-05');
    const e1 = (await get('/api/movimentos/atual', joana)).json();
    expect(e1.movimento).toMatchObject({ id: ontem.id, data_referencia: '2026-01-05', status: 'ABERTO', atrasado: true });
    expect(e1.pode_abrir).toBe(false);
    // não fecha sozinho nem com pendentes
    expect((await post(`/api/movimentos/${ontem.id}/fechar`, joana)).json().erro).toBe('PENDENTES_SEM_CONFERENCIA');
    const l = await lancar(app, joana, { veiculo_id: v.id, roleta: 1, arla_l: 0, diesel_l: 50 });
    expect(l.json().movimento_id).toBe(ontem.id);
    expect((await post(`/api/movimentos/${ontem.id}/fechar`, joana)).statusCode).toBe(200);
    // fechado: a tela passa a ser "abrir o de hoje", com o anterior ainda reabrível
    const e2 = (await get('/api/movimentos/atual', joana)).json();
    expect(e2.movimento).toBeNull();
    expect(e2.pode_abrir).toBe(true);
    // quem iniciou (marcos) e quem fechou (joana) podem reabrir; o admin também
    expect((await get('/api/movimentos/fechados', joana)).json()[0]).toMatchObject({ id: ontem.id, pode_reabrir: true });
    expect((await get('/api/movimentos/fechados', marcos)).json()[0]).toMatchObject({ id: ontem.id, pode_reabrir: true });
    expect(e2.ultimo.id).toBe(ontem.id);
    const hoje = await abrir(joana);
    expect((await get('/api/movimentos/atual', joana)).json().movimento.id).toBe(hoje.id);
    // aberto o próximo, o anterior só o admin reabre
    await post(`/api/movimentos/${hoje.id}/fechar`, joana, {});
    await prisma.movimento_veiculos.updateMany({ where: { movimento_id: hoje.id }, data: { situacao: 'ABASTECIDO' } });
    await post(`/api/movimentos/${hoje.id}/fechar`, joana);
    expect((await post(`/api/movimentos/${ontem.id}/reabrir`, marcos, { justificativa: 'corrigir' })).json().erro).toBe('FORA_DO_PLANTAO');
  });
});

describe('admin: correção, exclusão, dashboard e relatórios', () => {
  it('corrige com justificativa e exclui (volta a pendente)', async () => {
    const [v] = await criarVeiculos(1);
    await abrir();
    const a = (await lancar(app, marcos, { veiculo_id: v.id, roleta: 1, arla_l: 0, diesel_l: 290 })).json();
    expect((await patch(`/api/abastecimentos/${a.id}`, admin, { diesel_l: 200 })).statusCode).toBe(400);
    const c = await patch(`/api/abastecimentos/${a.id}`, admin, { diesel_l: '200,5', justificativa: 'digitou errado' });
    expect(c.statusCode, c.body).toBe(200);
    expect(c.json().flags).toContain('EDITADO');
    const det = (await get(`/api/abastecimentos/${a.id}`, admin)).json();
    expect(det.historico[0]).toMatchObject({ acao: 'CORRIGIR', justificativa: 'digitou errado', antes: { diesel_l: 290 }, depois: { diesel_l: 200.5 } });
    // abastecedor dentro da janela corrige o próprio
    expect((await patch(`/api/abastecimentos/${a.id}`, marcos, { diesel_l: 199 })).statusCode).toBe(200);
    expect((await patch(`/api/abastecimentos/${a.id}`, joana, { diesel_l: 199 })).statusCode).toBe(403);
    const d = await app.inject({ method: 'DELETE', url: `/api/abastecimentos/${a.id}`, headers: { cookie: admin }, payload: { justificativa: 'lançado no carro errado' } });
    expect(d.statusCode, d.body).toBe(200);
    expect((await prisma.movimento_veiculos.findFirstOrThrow({ where: { veiculo_id: v.id } })).situacao).toBe('PENDENTE');
  });

  it('dashboard e relatórios (json, csv, xlsx)', async () => {
    const vs = await criarVeiculos(3);
    const m = await abrir();
    await lancar(app, marcos, { veiculo_id: vs[0].id, roleta: 1, arla_l: 10, diesel_l: 200 });
    await patch(`/api/movimentos/${m.id}/veiculos/${vs[1].id}`, joana, { situacao: 'NAO_ABASTECIDO', motivo_id: motivoId, ciencia: true, roleta: 9 });
    const d = (await get('/api/dashboard', admin)).json();
    expect(d.progresso).toMatchObject({ total: 3, abastecidos: 1, nao_abastecidos: 1, pendentes: 1, ritmo_hora: 1 });
    expect(d.indicadores).toMatchObject({ diesel_l: 200, arla_l: 10, arla_pct: 5 });
    expect(d.por_abastecedor[0]).toMatchObject({ nome: 'Marcos', lancamentos: 1 });
    for (const c of ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8']) {
      const r = await get(`/api/relatorios/${c}`, admin);
      expect(r.statusCode, `${c}: ${r.body}`).toBe(200);
    }
    // R7: filtro pelo tipo da ocorrência (não pelo tipo do veículo)
    await prisma.movimento_veiculos.updateMany({ where: { movimento_id: m.id, veiculo_id: vs[2].id }, data: { roleta_flags: ['ROLETA_NAO_LIDA'], roleta_nao_lida_motivo: 'Visor apagado' } });
    const todas = (await get('/api/relatorios/R7', admin)).json();
    const so = (await get('/api/relatorios/R7?ocorrencia=ROLETA_NAO_LIDA', admin)).json();
    expect(so.colunas.map((c: { titulo: string }) => c.titulo)).toContain('Ocorrência');
    expect(so.linhas.length).toBeGreaterThan(0);
    expect(so.linhas.every((l: { flag: string }) => l.flag === 'Roleta não lida')).toBe(true);
    expect((await get('/api/relatorios/R7?ocorrencia=EDITADO', admin)).json().linhas.length).toBe(todas.linhas.filter((l: { flag: string }) => l.flag === 'Lançamento corrigido').length);
    expect((await get('/api/relatorios/R7?ocorrencia=ONIBUS', admin)).statusCode).toBe(400);
    // R2/R8: com e sem alerta
    const r2com = (await get('/api/relatorios/R2?ocorrencia=COM', admin)).json();
    const r2sem = (await get('/api/relatorios/R2?ocorrencia=SEM', admin)).json();
    const r2 = (await get('/api/relatorios/R2', admin)).json();
    expect(r2com.linhas.length + r2sem.linhas.length).toBe(r2.linhas.length);
    expect(r2sem.linhas.every((l: { flags: string }) => !l.flags)).toBe(true);
    expect((await get('/api/relatorios/R8?ocorrencia=ROLETA_NAO_LIDA', admin)).json().linhas.every((l: { situacao: string }) => l.situacao.startsWith('Não lida'))).toBe(true);
    // R3: motivo; R5: não abastecidos seguem o filtro de veículo; R6: situação
    expect((await get(`/api/relatorios/R3?motivo=${motivoId}`, admin)).json().linhas.length).toBeGreaterThan(0);
    expect((await get(`/api/relatorios/R3?motivo=${randomUUID()}`, admin)).json().linhas.length).toBe(0);
    const r5 = (await get(`/api/relatorios/R5?veiculo=${vs[0].numero_ordem}`, admin)).json();
    expect(r5.linhas.find((l: { abastecedor: string }) => l.abastecedor === 'Joana')).toBeUndefined();
    const r6ok = (await get('/api/relatorios/R6?situacao=ok', admin)).json();
    expect(r6ok.linhas.every((l: { situacao: string }) => l.situacao === 'OK')).toBe(true);
    const r3 = (await get('/api/relatorios/R3', admin)).json();
    expect(r3.linhas[0]).toMatchObject({ numero_ordem: '30102', situacao: 'NÃO ABASTECIDO', motivo: 'Manutenção', ciencia_por: 'Joana' });
    const csv = await get('/api/relatorios/R2?formato=csv', admin);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body.charCodeAt(0)).toBe(0xfeff);
    expect(csv.body).toContain(';200,0;');
    const x = await get('/api/relatorios/R1?formato=xlsx', admin);
    expect(x.statusCode).toBe(200);
    expect(x.rawPayload.subarray(0, 2).toString()).toBe('PK');
  });

  it('configurações: salva, valida e afeta as regras', async () => {
    const r = await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { janela_correcao_min: 0, aparencia: { cor_destaque: '#00AAFF' } } });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().config.aparencia.nome_app).toBe('CBH Abastecimento');
    expect(r.json().config.aparencia.cor_destaque).toBe('#00AAFF');
    const bad = await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { aparencia: { cor_destaque: 'azul' } } });
    expect(bad.statusCode).toBe(400);
    const pub = (await get('/api/configuracoes/publico', marcos)).json();
    expect(pub.janela_correcao_min).toBe(0);
    expect(pub.motivos.length).toBeGreaterThan(3);
    expect((await app.inject({ method: 'GET', url: '/api/configuracoes/aparencia' })).json().cor_destaque).toBe('#00AAFF');
  });

  it('campos extras: configura, aparece para o abastecedor, valida, corrige e sai no R2', async () => {
    const vs = await criarVeiculos(2);
    await prisma.veiculos.update({ where: { id: vs[1].id }, data: { tipo: 'MAQUINA' } });
    const campos = [
      { id: 'nivel_oleo', rotulo: 'Nível do óleo', tipo: 'opcoes', obrigatorio: true, ativo: true, tipos_veiculo: ['ONIBUS'], opcoes: ['OK', 'Baixo', 'Completado'] },
      { id: 'pneus_calibrados', rotulo: 'Pneus calibrados', tipo: 'sim_nao', obrigatorio: false, ativo: true, tipos_veiculo: [] },
      { id: 'temperatura', rotulo: 'Temperatura', tipo: 'decimal', obrigatorio: false, ativo: true, tipos_veiculo: [], unidade: '°C', min: 0, max: 130 },
    ];
    // opções com menos de 2 itens: recusado
    const ruim = await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { campos_extras: [{ ...campos[0], opcoes: ['OK'] }] } });
    expect(ruim.statusCode).toBe(400);
    const ok = await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { campos_extras: campos } });
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await get('/api/configuracoes/publico', marcos)).json().campos_extras).toHaveLength(3);

    await abrir();
    // obrigatório faltando → 400 apontando o campo
    const falta = await lancar(app, marcos, { veiculo_id: vs[0].id, roleta: 1, arla_l: 0, diesel_l: 50 });
    expect(falta.statusCode).toBe(400);
    expect(falta.json().campos).toHaveProperty('extra_nivel_oleo');
    const fora = await lancar(app, marcos, { veiculo_id: vs[0].id, roleta: 1, arla_l: 0, diesel_l: 50, extras: JSON.stringify({ nivel_oleo: 'OK', temperatura: '200' }) });
    expect(fora.json().campos).toHaveProperty('extra_temperatura');
    const r = await lancar(app, marcos, { veiculo_id: vs[0].id, roleta: 1, arla_l: 0, diesel_l: 50, extras: JSON.stringify({ nivel_oleo: 'Baixo', pneus_calibrados: 'sim', temperatura: '88,5', inventado: 'x' }) });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().extras).toEqual({ nivel_oleo: 'Baixo', pneus_calibrados: true, temperatura: 88.5 });
    // máquina: o campo só de ônibus não é pedido
    const maq = await lancar(app, marcos, { veiculo_id: vs[1].id, roleta: 1, arla_l: 0, diesel_l: 30 });
    expect(maq.statusCode, maq.body).toBe(201);

    // correção dos extras (vazio apaga o opcional)
    const c = await patch(`/api/abastecimentos/${r.json().id}`, marcos, { extras: { nivel_oleo: 'Completado', pneus_calibrados: '' } });
    expect(c.statusCode, c.body).toBe(200);
    expect(c.json().extras).toEqual({ nivel_oleo: 'Completado' });

    const r2 = (await get('/api/relatorios/R2', admin)).json();
    expect(r2.colunas.map((x: { titulo: string }) => x.titulo)).toEqual(expect.arrayContaining(['Nível do óleo', 'Pneus calibrados', 'Temperatura (°C)']));
    expect(r2.linhas.find((l: { numero_ordem: string }) => l.numero_ordem === '30101')).toMatchObject({ extra_nivel_oleo: 'Completado', extra_pneus_calibrados: '' });

    // desativado: deixa de ser exigido, e o valor já gravado é preservado numa correção
    await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { campos_extras: campos.map((x) => ({ ...x, ativo: false })) } });
    const c2 = await patch(`/api/abastecimentos/${r.json().id}`, marcos, { diesel_l: 51, extras: {} });
    expect(c2.statusCode, c2.body).toBe(200);
    expect(c2.json().extras).toEqual({ nivel_oleo: 'Completado' });
  });

  it('admin exclui um movimento: some com lançamentos e fotos, recalcula a roleta seguinte e audita', async () => {
    const [v] = await criarVeiculos(1);
    const u = await prisma.usuarios.findUniqueOrThrow({ where: { login: 'marcos' } });
    const criar = async (data: string, roleta: bigint, anterior: bigint | null) => {
      const m = await prisma.movimentos.create({ data: { data_referencia: dataDB(data), status: 'FECHADO', aberto_em: new Date(`${data}T21:00:00Z`), aberto_por: u.id, fechado_por: u.id, fechado_em: new Date(`${data}T23:00:00Z`) } });
      await prisma.movimento_veiculos.create({ data: { movimento_id: m.id, veiculo_id: v.id, situacao: 'NAO_ABASTECIDO', motivo_id: motivoId, ciencia_por: u.id, ciencia_em: new Date(), roleta, roleta_anterior: anterior, passageiros: anterior === null ? null : Number(roleta - anterior), movimentos_acumulados: 1 } });
      return m;
    };
    await criar('2026-01-10', 1000n, null);
    const meio = await criar('2026-01-11', 1100n, 1000n);
    const fim = await criar('2026-01-12', 1250n, 1100n);
    // o do meio tem um lançamento com foto
    await abrir();
    const l = (await lancar(app, marcos, { veiculo_id: v.id, roleta: 1300, arla_l: 0, diesel_l: 50, confirma_leitura: true })).json();
    const foto = (await prisma.abastecimentos.findUniqueOrThrow({ where: { id: l.id } })).foto_path;
    await prisma.abastecimentos.update({ where: { id: l.id }, data: { movimento_id: meio.id } });

    const del = (id: string, cookie: string, payload: object) => app.inject({ method: 'DELETE', url: `/api/movimentos/${id}`, headers: { cookie }, payload });
    expect((await del(meio.id, marcos, { justificativa: 'teste' })).statusCode).toBe(403);
    expect((await del(meio.id, admin, { justificativa: '' })).statusCode).toBe(400);
    const r = await del(meio.id, admin, { justificativa: 'Aberto por engano' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ data_referencia: '2026-01-11', abastecimentos: 1, leituras_recalculadas: 1 });
    expect(await prisma.movimentos.findUnique({ where: { id: meio.id } })).toBeNull();
    expect(await prisma.abastecimentos.findUnique({ where: { id: l.id } })).toBeNull();
    const { existsSync } = await import('node:fs');
    const { caminhoAbsoluto } = await import('../src/lib/fotos');
    expect(existsSync(caminhoAbsoluto(foto))).toBe(false);
    // a leitura de 12/01 passa a contar desde 10/01 (o 11 não existe mais): 250 passageiros
    const linhaFim = await prisma.movimento_veiculos.findFirstOrThrow({ where: { movimento_id: fim.id } });
    expect(linhaFim).toMatchObject({ roleta_anterior: 1000n, passageiros: 250, movimentos_acumulados: 1 });
    const aud = await prisma.auditoria.findFirstOrThrow({ where: { entidade_id: meio.id, acao: 'EXCLUIR' } });
    expect(aud.justificativa).toBe('Aberto por engano');
    expect(aud.antes).toMatchObject({ data_referencia: '2026-01-11', abastecimentos: 1 });
    expect((await del(meio.id, admin, { justificativa: 'de novo' })).statusCode).toBe(404);
    // excluir o aberto de hoje libera abrir de novo
    const atual = (await get('/api/movimentos/atual', admin)).json();
    expect((await del(atual.movimento.id, admin, { justificativa: 'Aberto por engano' })).statusCode).toBe(200);
    expect((await get('/api/movimentos/atual', marcos)).json()).toMatchObject({ movimento: null, pode_abrir: true });
  });

  it('troca a foto do lançamento: abastecedor (os seus) e admin (com justificativa)', async () => {
    const [v] = await criarVeiculos(1);
    await abrir();
    const l = (await lancar(app, marcos, { veiculo_id: v.id, roleta: 1, arla_l: 0, diesel_l: 50 })).json();
    const antes = (await prisma.abastecimentos.findUniqueOrThrow({ where: { id: l.id } })).foto_path;
    const etag1 = (await get(`/api/fotos/${l.id}`, marcos)).headers.etag;
    const enviar = (cookie: string, campos: Record<string, string> = {}, comFoto = true) =>
      fotoJpeg().then((f) => {
        const m = multipart(campos, comFoto ? f : undefined);
        return app.inject({ method: 'PUT', url: `/api/abastecimentos/${l.id}/foto`, payload: m.payload, headers: { ...m.headers, cookie } });
      });
    expect((await enviar(joana)).statusCode).toBe(403);
    expect((await enviar(marcos, {}, false)).statusCode).toBe(400);
    const ok = await enviar(marcos);
    expect(ok.statusCode, ok.body).toBe(200);
    const depois = (await prisma.abastecimentos.findUniqueOrThrow({ where: { id: l.id } })).foto_path;
    expect(depois).not.toBe(antes);
    expect(ok.json().flags).toContain('EDITADO');
    const aud = await prisma.auditoria.findFirst({ where: { entidade_id: l.id, acao: 'TROCAR_FOTO' } });
    expect(aud?.antes).toMatchObject({ foto_path: antes });
    // outra versão (ETag muda); a foto não fica guardada no aparelho
    const f2 = await get(`/api/fotos/${l.id}`, marcos);
    expect(f2.headers.etag).not.toBe(etag1);
    expect(f2.headers['cache-control']).toBe('private, no-store');
    const f304 = await app.inject({ method: 'GET', url: `/api/fotos/${l.id}`, headers: { cookie: marcos, 'if-none-match': String(f2.headers.etag) } });
    expect(f304.statusCode).toBe(304);
    // admin precisa de justificativa
    expect((await enviar(admin)).statusCode).toBe(400);
    expect((await enviar(admin, { justificativa: 'Foto tremida' })).statusCode).toBe(200);
  });
});


describe('campos do lançamento configuráveis', () => {
  const put = (url: string, cookie: string, payload: object) => app.inject({ method: 'PUT', url, headers: { cookie }, payload });
  const semFoto = (campos: Record<string, string | number>) => {
    const m = multipart(Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, String(v)])));
    return app.inject({ method: 'POST', url: '/api/abastecimentos', payload: m.payload, headers: { ...m.headers, cookie: marcos, 'idempotency-key': randomUUID() } });
  };

  it('padrão mantém a premissa: foto obrigatória, km não pedido', async () => {
    const [v] = await criarVeiculos(1);
    await abrir();
    expect((await semFoto({ veiculo_id: v.id, roleta: 1, arla_l: 0, diesel_l: 50 })).statusCode).toBe(400);
    const ok = await lancar(app, marcos, { veiculo_id: v.id, roleta: 1, arla_l: 0, diesel_l: 50, odometro_km: 1234 });
    expect(ok.statusCode, ok.body).toBe(201);
    expect((await prisma.abastecimentos.findUniqueOrThrow({ where: { id: ok.json().id } })).odometro_km).toBeNull();
  });

  it('foto opcional, km obrigatório e ARLA desligado', async () => {
    const base = (await get('/api/configuracoes', admin)).json();
    const cs = base.config?.campos_sistema ?? base.campos_sistema;
    const r = await put('/api/configuracoes', admin, {
      campos_sistema: {
        ...cs,
        foto: { ...cs.foto, obrigatorio: false },
        km: { ...cs.km, ativo: true, obrigatorio: true },
        arla: { ...cs.arla, ativo: false },
        diesel: { ...cs.diesel, rotulo: 'Combustível (L)' },
      },
    });
    expect(r.statusCode, r.body).toBe(200);
    const pub = (await get('/api/configuracoes/publico', marcos)).json();
    const pcs = pub.campos_sistema ?? pub.config?.campos_sistema;
    expect(pcs.diesel).toMatchObject({ ativo: true, obrigatorio: true, rotulo: 'Combustível (L)' });

    const [v] = await criarVeiculos(1);
    await abrir();
    const semKm = await semFoto({ veiculo_id: v.id, roleta: 1, diesel_l: 50 });
    expect(semKm.statusCode).toBe(400);
    const ok = await semFoto({ veiculo_id: v.id, roleta: 1, diesel_l: 50, odometro_km: 98765 });
    expect(ok.statusCode, ok.body).toBe(201);
    const salvo = await prisma.abastecimentos.findUniqueOrThrow({ where: { id: ok.json().id } });
    expect(salvo.odometro_km).toBe(98765);
    expect(salvo.arla_l).toBeNull();
    expect(salvo.foto_path).toBe('REMOVIDA');
  });

  it('diesel desligado e roleta opcional: lança sem os dois e o movimento fecha', async () => {
    const cs = (await get('/api/configuracoes', admin)).json().config.campos_sistema;
    const r = await put('/api/configuracoes', admin, {
      campos_sistema: { ...cs, diesel: { ...cs.diesel, ativo: false }, roleta: { ...cs.roleta, obrigatorio: false } },
    });
    expect(r.statusCode, r.body).toBe(200);
    const [v] = await criarVeiculos(1);
    const mov = await abrir();
    const ok = await lancar(app, marcos, { veiculo_id: v.id, arla_l: 0, diesel_l: 50 });
    expect(ok.statusCode, ok.body).toBe(201);
    const salvo = await prisma.abastecimentos.findUniqueOrThrow({ where: { id: ok.json().id } });
    expect(salvo.diesel_l).toBeNull();
    expect(ok.json()).toMatchObject({ diesel_l: null, usa_diesel: false, roleta: null });
    const f = await post(`/api/movimentos/${mov.id}/fechar`, admin);
    expect(f.statusCode, f.body).toBe(200);
  });

  it('diesel opcional aceita vazio; obrigatório recusa', async () => {
    const [v1, v2] = await criarVeiculos(2);
    await abrir();
    expect((await lancar(app, marcos, { veiculo_id: v1.id, roleta: 1, arla_l: 0 })).statusCode).toBe(400);
    const cs = (await get('/api/configuracoes', admin)).json().config.campos_sistema;
    await put('/api/configuracoes', admin, { campos_sistema: { ...cs, diesel: { ...cs.diesel, obrigatorio: false } } });
    const ok = await lancar(app, marcos, { veiculo_id: v2.id, roleta: 1, arla_l: 0 });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().diesel_l).toBeNull();
  });
});

describe('concluir lançamento depois (laranja)', () => {
  const concluir = (id: string, cookie: string, campos: Record<string, string | number>) => {
    const m = multipart(Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, String(v)])));
    return app.inject({ method: 'POST', url: `/api/abastecimentos/${id}/concluir`, payload: m.payload, headers: { ...m.headers, cookie } });
  };

  it('diesel e ARLA "pode concluir depois": salva em branco, fica laranja, bloqueia o fechamento e outro abastecedor conclui', async () => {
    const cs = (await get('/api/configuracoes', admin)).json().config.campos_sistema;
    const r = await app.inject({
      method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin },
      payload: { campos_sistema: { ...cs, diesel: { ...cs.diesel, concluir_depois: true }, arla: { ...cs.arla, concluir_depois: true } } },
    });
    expect(r.statusCode, r.body).toBe(200);
    const [v, v2] = await criarVeiculos(2);
    const mov = await abrir();
    const l = await lancar(app, marcos, { veiculo_id: v.id, roleta: 1 });
    expect(l.statusCode, l.body).toBe(201);
    expect(l.json()).toMatchObject({ diesel_l: null, arla_l: null, a_concluir: ['arla', 'diesel'] });
    const l2 = await lancar(app, marcos, { veiculo_id: v2.id, roleta: 1, diesel_l: 40, arla_l: 0 });
    expect(l2.json().a_concluir).toEqual([]);

    const q = (await get('/api/movimentos/atual', marcos)).json().quadro;
    expect(q.itens.find((i: { veiculo_id: string }) => i.veiculo_id === v.id).a_concluir).toEqual(['arla', 'diesel']);
    expect(q.resumo.a_concluir).toBe(1);

    const f = await post(`/api/movimentos/${mov.id}/fechar`, admin);
    expect(f.statusCode).toBe(409);
    expect(f.json().erro).toBe('LANCAMENTOS_A_CONCLUIR');

    const id = l.json().id;
    expect((await concluir(id, joana, { diesel_l: '50' })).statusCode).toBe(400); // falta o ARLA
    expect((await concluir(id, joana, { diesel_l: '9999', arla_l: '3' })).statusCode).toBe(400); // acima do tanque
    const ok = await concluir(id, joana, { diesel_l: '50,5', arla_l: '3' });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ diesel_l: 50.5, arla_l: 3, a_concluir: [] });
    expect(ok.json().flags).not.toContain('EDITADO');
    expect((await concluir(id, joana, { diesel_l: '10', arla_l: '1' })).statusCode).toBe(409); // já completo
    const aud = await prisma.auditoria.findFirst({ where: { entidade_id: id, acao: 'CONCLUIR' } });
    expect(aud).not.toBeNull();

    expect((await post(`/api/movimentos/${mov.id}/fechar`, admin)).statusCode).toBe(200);
  });

  it('sem "pode concluir depois" o obrigatório continua recusando vazio', async () => {
    const [v] = await criarVeiculos(1);
    await abrir();
    expect((await lancar(app, marcos, { veiculo_id: v.id, roleta: 1, arla_l: 0 })).statusCode).toBe(400);
  });
});

describe('campo extra só em alguns dias da semana (com alerta)', () => {
  it('é pedido no dia do movimento marcado e some nos outros dias', async () => {
    const [v1, v2] = await criarVeiculos(2);
    const mov = (await abrir()) as { id: string; data_referencia: string };
    const hoje = diaDaSemana(mov.data_referencia);
    const campo = (dias: number[]) => ({
      id: 'agua', rotulo: 'Água conferida?', tipo: 'sim_nao', obrigatorio: true, ativo: true, tipos_veiculo: [],
      dias_semana: dias, alerta: 'Confira a água do reservatório antes de abastecer.',
    });
    const put = (dias: number[]) => app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { campos_extras: [campo(dias)] } });
    // outro dia: não é pedido (nem gravado)
    expect((await put([(hoje + 1) % 7])).statusCode).toBe(200);
    const fora = await lancar(app, marcos, { veiculo_id: v1.id, roleta: 1, arla_l: 0, diesel_l: 50, extras: JSON.stringify({ agua: 'sim' }) });
    expect(fora.statusCode, fora.body).toBe(201);
    expect(fora.json().extras).toEqual({});
    // hoje: obrigatório
    expect((await put([hoje])).statusCode).toBe(200);
    const pub = (await get('/api/configuracoes/publico', marcos)).json();
    expect(pub.campos_extras[0]).toMatchObject({ dias_semana: [hoje], alerta: expect.stringContaining('água') });
    expect((await lancar(app, marcos, { veiculo_id: v2.id, roleta: 1, arla_l: 0, diesel_l: 50 })).statusCode).toBe(400);
    const ok = await lancar(app, marcos, { veiculo_id: v2.id, roleta: 1, arla_l: 0, diesel_l: 50, extras: JSON.stringify({ agua: 'sim' }) });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().extras).toEqual({ agua: true });
    // dia inválido é recusado
    expect((await put([7])).statusCode).toBe(400);
  });
});

describe('campo extra em rodízio (frota dividida pelos dias)', () => {
  it('pede só no dia do veículo, cobra o atrasado no próximo lançamento e o admin muda o dia', async () => {
    const vs = await criarVeiculos(14);
    const mov = (await abrir()) as { id: string; data_referencia: string };
    const data = mov.data_referencia;
    const campo = { id: 'agua', rotulo: 'Conferir água', tipo: 'sim_nao', obrigatorio: true, ativo: true, tipos_veiculo: [], frequencia: 'rodizio', rodizio_ciclo: 7, dias_semana: [6] };
    const put = await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { campos_extras: [campo] } });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json().config.campos_extras[0]).toMatchObject({ frequencia: 'rodizio', rodizio_inicio: expect.any(String) });
    // 14 veículos em 7 dias: 2 por dia
    const div = (await get('/api/rodizio/agua', admin)).json();
    expect(div.dias.map((d: { total: number }) => d.total)).toEqual([2, 2, 2, 2, 2, 2, 2]);
    expect(div.dias[6].nome).toBe('sábado');
    const pend = (await get('/api/lancamento/pendentes', marcos)).json().veiculos as { veiculo_id: string; rodizio: { devidos: Record<string, string> } | null }[];
    const doDia = pend.filter((p) => p.rodizio?.devidos.agua === 'dia');
    expect(doDia).toHaveLength(2);
    const fora = pend.find((p) => !p.rodizio?.devidos.agua)!;
    // do dia: obrigatório; fora do dia: não é pedido nem gravado
    expect((await lancar(app, marcos, { veiculo_id: doDia[0].veiculo_id, roleta: 1, arla_l: 0, diesel_l: 50 })).statusCode).toBe(400);
    const ok = await lancar(app, marcos, { veiculo_id: doDia[0].veiculo_id, roleta: 1, arla_l: 0, diesel_l: 50, extras: JSON.stringify({ agua: 'sim' }) });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().extras).toEqual({ agua: true });
    const nao = await lancar(app, marcos, { veiculo_id: fora.veiculo_id, roleta: 1, arla_l: 0, diesel_l: 50, extras: JSON.stringify({ agua: 'sim' }) });
    expect(nao.statusCode, nao.body).toBe(201);
    expect(nao.json().extras).toEqual({});
    // no quadro: o que já respondeu sai; o outro do dia continua devendo
    const quadro = (await get('/api/movimentos/atual', marcos)).json().quadro.itens as { veiculo_id: string; rodizio: unknown }[];
    expect(quadro.find((i) => i.veiculo_id === doDia[0].veiculo_id)!.rodizio).toBeNull();
    expect(quadro.find((i) => i.veiculo_id === doDia[1].veiculo_id)!.rodizio).toMatchObject({ devidos: { agua: 'dia' } });

    // atrasado: o dia do veículo foi ontem, o rodízio já valia e ele não conferiu
    const ontem = (slotDoDia(data, 7) + 6) % 7;
    const atrasado = vs.find((v) => v.id !== fora.veiculo_id && !doDia.some((d) => d.veiculo_id === v.id))!;
    await prisma.rodizio_veiculos.update({ where: { campo_id_veiculo_id: { campo_id: 'agua', veiculo_id: atrasado.id } }, data: { slot: ontem, atribuido_em: dataDB(somarDias(data, -20)) } });
    const cfgRow = await prisma.configuracoes.findUniqueOrThrow({ where: { chave: 'campos_extras' } });
    const campos = (cfgRow.valor as { rodizio_inicio: string }[]).map((c) => ({ ...c, rodizio_inicio: somarDias(data, -20) }));
    await prisma.configuracoes.update({ where: { chave: 'campos_extras' }, data: { valor: campos } });
    invalidarConfig();
    const pend2 = (await get('/api/lancamento/pendentes', marcos)).json().veiculos as { veiculo_id: string; rodizio: { devidos: Record<string, string> } | null }[];
    expect(pend2.find((p) => p.veiculo_id === atrasado.id)!.rodizio!.devidos.agua).toBe('atrasado');
    const sit = (await get('/api/rodizio/agua', admin)).json().veiculos.find((v: { veiculo_id: string }) => v.veiculo_id === atrasado.id);
    expect(sit.situacao).toBe('atrasado');
    // admin muda o dia: conta a partir de hoje, sai do atraso
    const mud = await patch(`/api/rodizio/agua/veiculos/${atrasado.id}`, admin, { slot: (slotDoDia(data, 7) + 2) % 7 });
    expect(mud.statusCode, mud.body).toBe(200);
    const pend3 = (await get('/api/lancamento/pendentes', marcos)).json().veiculos as { veiculo_id: string; rodizio: { devidos: Record<string, string> } | null }[];
    expect(pend3.find((p) => p.veiculo_id === atrasado.id)!.rodizio?.devidos.agua).toBeUndefined();
    expect((await patch(`/api/rodizio/agua/veiculos/${atrasado.id}`, admin, { slot: 7 })).statusCode).toBe(400);
    expect((await patch(`/api/rodizio/agua/veiculos/${atrasado.id}`, marcos, { slot: 1 })).statusCode).toBe(403);
    // redividir mantém o equilíbrio
    expect((await post('/api/rodizio/agua/redistribuir', admin)).statusCode).toBe(200);
    expect((await get('/api/rodizio/agua', admin)).json().dias.map((d: { total: number }) => d.total)).toEqual([2, 2, 2, 2, 2, 2, 2]);
    // ciclo novo: frota redividida
    const p14 = await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { campos_extras: [{ ...campo, rodizio_ciclo: 14 }] } });
    expect(p14.statusCode, p14.body).toBe(200);
    expect((await get('/api/rodizio/agua', admin)).json().dias).toHaveLength(14);
  });
});

describe('rodízio: "Não" fica pendente até o "Sim"', () => {
  it('continua no quadro, outro abastecedor confirma com foto; sem confirmar, é cobrado no próximo movimento', async () => {
    await criarVeiculos(14);
    const mov = (await abrir()) as { id: string; data_referencia: string };
    const campo = { id: 'agua', rotulo: 'Água conferida?', tipo: 'sim_nao', obrigatorio: true, ativo: true, tipos_veiculo: [], exigir_foto: true, frequencia: 'rodizio', rodizio_ciclo: 7 };
    expect((await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { campos_extras: [campo] } })).statusCode).toBe(200);
    type P = { veiculo_id: string; rodizio: { devidos: Record<string, string>; aguardando?: string[] } | null };
    const pend = (await get('/api/lancamento/pendentes', marcos)).json().veiculos as P[];
    const [v1, v2] = pend.filter((p) => p.rodizio?.devidos.agua);
    const fora = pend.find((p) => !p.rodizio?.devidos.agua)!;
    const nao = { roleta: 1, arla_l: 0, diesel_l: 50, extras: JSON.stringify({ agua: 'nao' }) };
    // "Não" salva sem foto e o veículo continua devendo
    const a1 = await lancar(app, marcos, { ...nao, veiculo_id: v1.veiculo_id });
    expect(a1.statusCode, a1.body).toBe(201);
    const a2 = await lancar(app, marcos, { ...nao, veiculo_id: v2.veiculo_id });
    const a3 = await lancar(app, marcos, { ...nao, veiculo_id: fora.veiculo_id });
    const noQuadro = async (id: string) => ((await get('/api/movimentos/atual', marcos)).json().quadro.itens as P[]).find((i) => i.veiculo_id === id)!.rodizio;
    expect(await noQuadro(v1.veiculo_id)).toMatchObject({ devidos: { agua: 'dia' }, aguardando: ['agua'] });
    expect(await noQuadro(fora.veiculo_id)).toBeNull();

    const conferir = async (id: string, cookie: string, campoId = 'agua', foto?: Buffer) => {
      const m = multipart({ campo: campoId }, foto);
      return app.inject({ method: 'POST', url: `/api/abastecimentos/${id}/conferir`, payload: m.payload, headers: { ...m.headers, cookie } });
    };
    expect((await conferir(a1.json().id, joana)).statusCode).toBe(400); // exige foto
    expect((await patch(`/api/abastecimentos/${a1.json().id}`, marcos, { extras: { agua: 'sim' } })).statusCode).toBe(400); // na correção também
    expect((await conferir(a1.json().id, joana, 'nada', await fotoJpeg())).statusCode).toBe(400);
    expect((await conferir(a3.json().id, joana, 'agua', await fotoJpeg())).statusCode).toBe(400); // não é do dia
    const ok = await conferir(a1.json().id, joana, 'agua', await fotoJpeg());
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ extras: { agua: true }, fotos_extras: ['agua'], abastecedor: a1.json().abastecedor });
    expect(await noQuadro(v1.veiculo_id)).toBeNull();
    expect((await conferir(a1.json().id, joana, 'agua', await fotoJpeg())).statusCode).toBe(409);
    expect(await prisma.auditoria.count({ where: { entidade_id: a1.json().id, acao: 'CONFERIR' } })).toBe(1);

    // sem resposta (ex.: abastecido antes de ligar o rodízio): não aparece como "falta voltar"
    await prisma.abastecimentos.update({ where: { id: a2.json().id }, data: { extras: {} } });
    expect((await noQuadro(v2.veiculo_id))!.aguardando).toEqual([]);
    await prisma.abastecimentos.update({ where: { id: a2.json().id }, data: { extras: { agua: false } } });

    // movimento passado: o "Não" não conta como conferido, o "Sim" conta
    await prisma.movimentos.update({ where: { id: mov.id }, data: { status: 'FECHADO', fechado_em: new Date() } });
    expect((await conferir(a2.json().id, joana, 'agua', await fotoJpeg())).statusCode).toBe(409);
    const cfg = (await get('/api/configuracoes', admin)).json().config;
    const amanha = await rodizioDoMovimento(cfg, somarDias(mov.data_referencia, 1));
    expect(amanha.get(v1.veiculo_id)!.devidos.agua).toBeUndefined();
    expect(amanha.get(v2.veiculo_id)!.devidos.agua).toBe('atrasado');
  });
});

describe('campos do sistema por dia da semana', () => {
  it('roleta e diesel marcados para outro dia não são pedidos no movimento de hoje e o fechamento não cobra', async () => {
    const [v] = await criarVeiculos(1);
    const mov = (await abrir()) as { id: string; data_referencia: string };
    const amanha = (diaDaSemana(mov.data_referencia) + 1) % 7;
    const cs = (await get('/api/configuracoes', admin)).json().config.campos_sistema;
    const r = await app.inject({
      method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin },
      payload: { campos_sistema: { ...cs, roleta: { ...cs.roleta, dias_semana: [amanha] }, diesel: { ...cs.diesel, dias_semana: [amanha], alerta: 'Só amanhã' } } },
    });
    expect(r.statusCode, r.body).toBe(200);
    const pend = (await get('/api/lancamento/pendentes', marcos)).json().veiculos.find((x: { veiculo_id: string }) => x.veiculo_id === v.id);
    expect(pend.usa_roleta).toBe(false);
    const ok = await lancar(app, marcos, { veiculo_id: v.id, arla_l: 0 });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toMatchObject({ diesel_l: null, roleta: null, usa_diesel: false, usa_roleta: false });
    expect((await post(`/api/movimentos/${mov.id}/fechar`, admin)).statusCode).toBe(200);
  });
});

describe('campos extras com foto', () => {
  it('"Exigir foto" e tipo "Só foto": recusa sem foto, grava, serve, sai no R2 e troca na correção', async () => {
    const [v1, v2] = await criarVeiculos(2);
    await abrir();
    const campos = [
      { id: 'agua', rotulo: 'Água conferida?', tipo: 'sim_nao', obrigatorio: true, ativo: true, tipos_veiculo: [], exigir_foto: true },
      { id: 'painel', rotulo: 'Foto do painel', tipo: 'foto', obrigatorio: false, ativo: true, tipos_veiculo: [] },
    ];
    const put = await app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { campos_extras: campos } });
    expect(put.statusCode, put.body).toBe(200);
    const enviar = async (veiculo: string, extras: Record<string, Buffer>) => {
      const m = multipart({ veiculo_id: veiculo, roleta: 1, arla_l: 0, diesel_l: 50, extras: JSON.stringify({ agua: 'sim' }) }, await fotoJpeg(), extras);
      return app.inject({ method: 'POST', url: '/api/abastecimentos', payload: m.payload, headers: { ...m.headers, cookie: marcos, 'idempotency-key': randomUUID() } });
    };
    const sem = await enviar(v1.id, {});
    expect(sem.statusCode).toBe(400);
    expect(sem.json().campos).toHaveProperty('extra_agua');
    const ok = await enviar(v1.id, { foto_extra_agua: await fotoJpeg(), foto_extra_painel: await fotoJpeg(), foto_extra_inexistente: await fotoJpeg() });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().fotos_extras.sort()).toEqual(['agua', 'painel']);
    expect(ok.json().extras).toEqual({ agua: true });
    const id = ok.json().id;
    const img = await app.inject({ method: 'GET', url: `/api/fotos/${id}?campo=agua`, headers: { cookie: marcos } });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect((await app.inject({ method: 'GET', url: `/api/fotos/${id}?campo=nada`, headers: { cookie: marcos } })).statusCode).toBe(404);
    // "Só foto" opcional: dá para lançar sem
    expect((await enviar(v2.id, { foto_extra_agua: await fotoJpeg() })).statusCode).toBe(201);

    // troca da foto do campo na correção
    const antes = (await prisma.abastecimentos.findUniqueOrThrow({ where: { id } })).fotos_extras as Record<string, { path: string }>;
    const m = multipart({}, await fotoJpeg());
    const troca = await app.inject({ method: 'PUT', url: `/api/abastecimentos/${id}/foto?campo=agua`, payload: m.payload, headers: { ...m.headers, cookie: marcos } });
    expect(troca.statusCode, troca.body).toBe(200);
    const depois = (await prisma.abastecimentos.findUniqueOrThrow({ where: { id } })).fotos_extras as Record<string, { path: string }>;
    expect(depois.agua.path).not.toBe(antes.agua.path);
    expect(depois.painel.path).toBe(antes.painel.path);

    const r2 = (await get('/api/relatorios/R2?formato=json', admin)).json();
    const col = r2.colunas.map((c: { campo: string }) => c.campo);
    expect(col).toEqual(expect.arrayContaining(['extra_agua', 'extra_foto_agua', 'extra_foto_painel']));
    expect(col).not.toContain('extra_painel');
  });
});

describe('foto de contraprova nos campos do sistema', () => {
  it('"Exigir foto" na roleta e no diesel: cobra quando digitado, grava, sai no R2; diesel concluído depois também pede', async () => {
    const cs = (await get('/api/configuracoes', admin)).json().config.campos_sistema;
    const put = await app.inject({
      method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin },
      payload: { campos_sistema: { ...cs, roleta: { ...cs.roleta, exigir_foto: true }, diesel: { ...cs.diesel, exigir_foto: true, concluir_depois: true } } },
    });
    expect(put.statusCode, put.body).toBe(200);
    const [v1, v2] = await criarVeiculos(2);
    await abrir();
    const enviar = async (veiculo: string, campos: Record<string, unknown>, extras: Record<string, Buffer>) => {
      const m = multipart({ veiculo_id: veiculo, arla_l: 0, ...campos }, await fotoJpeg(), extras);
      return app.inject({ method: 'POST', url: '/api/abastecimentos', payload: m.payload, headers: { ...m.headers, cookie: marcos, 'idempotency-key': randomUUID() } });
    };
    const sem = await enviar(v1.id, { roleta: 10, diesel_l: 50 }, { foto_extra_sis_roleta: await fotoJpeg() });
    expect(sem.statusCode).toBe(400);
    expect(sem.json().campos).toEqual({ foto_diesel: 'Diesel (L): tire a foto para comprovar.' });
    const ok = await enviar(v1.id, { roleta: 10, diesel_l: 50 }, { foto_extra_sis_roleta: await fotoJpeg(), foto_extra_sis_diesel: await fotoJpeg() });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().fotos_extras.sort()).toEqual(['sis_diesel', 'sis_roleta']);
    const img = await app.inject({ method: 'GET', url: `/api/fotos/${ok.json().id}?campo=sis_roleta`, headers: { cookie: marcos } });
    expect(img.statusCode).toBe(200);

    // roleta "não consegui ler" e diesel para concluir depois: sem foto agora
    const v2l = await enviar(v2.id, { roleta_nao_lida_motivo: 'Outro' }, {});
    expect(v2l.statusCode, v2l.body).toBe(201);
    expect(v2l.json().a_concluir).toEqual(['diesel']);
    const concluir = async (extras: Record<string, Buffer>) => {
      const m = multipart({ diesel_l: '40' }, undefined, extras);
      return app.inject({ method: 'POST', url: `/api/abastecimentos/${v2l.json().id}/concluir`, payload: m.payload, headers: { ...m.headers, cookie: marcos } });
    };
    const c1 = await concluir({});
    expect(c1.statusCode).toBe(400);
    expect(c1.json().campos).toHaveProperty('foto_diesel');
    const c2 = await concluir({ foto_extra_sis_diesel: await fotoJpeg() });
    expect(c2.statusCode, c2.body).toBe(200);
    expect(c2.json().fotos_extras).toEqual(['sis_diesel']);

    // troca na correção
    const m = multipart({}, await fotoJpeg());
    const troca = await app.inject({ method: 'PUT', url: `/api/abastecimentos/${ok.json().id}/foto?campo=sis_roleta`, payload: m.payload, headers: { ...m.headers, cookie: marcos } });
    expect(troca.statusCode, troca.body).toBe(200);

    const r2 = (await get('/api/relatorios/R2?formato=json', admin)).json();
    expect(r2.colunas.map((c: { campo: string }) => c.campo)).toEqual(expect.arrayContaining(['foto_sis_roleta', 'foto_sis_diesel']));
    expect(r2.linhas.find((l: { foto_sis_roleta: string | null }) => l.foto_sis_roleta)?.foto_sis_roleta).toContain('?campo=sis_roleta');
    // layout "planilha": a foto fica onde o admin colocou; as outras entram no fim
    const cfgResp = (await get('/api/configuracoes', admin)).json();
    expect(cfgResp.colunas_r2.map((c: { campo: string }) => c.campo)).toEqual(expect.arrayContaining(['foto_sis_roleta', 'foto_sis_diesel']));
    const lay = await app.inject({
      method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin },
      payload: { r2_layout_planilha: [{ campo: 'numero_ordem', titulo: 'Carro' }, { campo: 'foto_sis_roleta', titulo: 'Foto catraca' }, { campo: 'roleta', titulo: 'Catraca' }] },
    });
    expect(lay.statusCode, lay.body).toBe(200);
    const pl = (await get('/api/relatorios/R2?formato=json&layout=planilha', admin)).json();
    expect(pl.colunas.map((c: { titulo: string }) => c.titulo).slice(0, 4)).toEqual(['Carro', 'Foto catraca', 'Catraca', 'Diesel (L) (foto)']);
    expect(pl.colunas[1].tipo).toBe('link');
    // R8 (Roleta / SBE): link da foto da roleta
    const r8 = (await get('/api/relatorios/R8?formato=json', admin)).json();
    expect(r8.colunas.map((c: { campo: string }) => c.campo)).toContain('foto_roleta');
    expect(r8.linhas.some((l: { foto_roleta: string | null }) => l.foto_roleta?.includes('?campo=sis_roleta'))).toBe(true);
    await post('/api/configuracoes/restaurar', admin, { chaves: ['r2_layout_planilha', 'campos_sistema'] });
  });
});

describe('logo do sistema', () => {
  it('envia, serve com cache, vale ao salvar a aparência e some ao restaurar', async () => {
    const dados = `data:image/jpeg;base64,${(await fotoJpeg()).toString('base64')}`;
    expect((await post('/api/configuracoes/logo', marcos, { dados })).statusCode).toBe(403);
    expect((await post('/api/configuracoes/logo', admin, { dados: 'data:image/svg+xml;base64,PHN2Zz4=' })).statusCode).toBe(400);
    expect((await post('/api/configuracoes/logo', admin, { dados: 'data:image/png;base64,aGVsbG8=' })).statusCode).toBe(400);
    const r = await post('/api/configuracoes/logo', admin, { dados });
    expect(r.statusCode, r.body).toBe(200);
    const { id } = r.json();
    expect(id).toMatch(/^[a-f0-9]{16}$/);
    const img = await app.inject({ method: 'GET', url: `/api/configuracoes/logo/${id}` });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.headers['cache-control']).toContain('immutable');

    const put = (logo: string) => app.inject({ method: 'PUT', url: '/api/configuracoes', headers: { cookie: admin }, payload: { aparencia: { logo } } });
    expect((await put('0123456789abcdef')).statusCode).toBe(400);
    expect((await put(id)).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/configuracoes/aparencia' })).json().logo).toBe(id);
    const cfg = (await get('/api/configuracoes', admin)).json();
    expect(cfg.personalizadas.some((k: string) => k.startsWith('_'))).toBe(false);

    expect((await post('/api/configuracoes/restaurar', admin, { chaves: ['aparencia'] })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/configuracoes/aparencia' })).json().logo).toBe('');
    expect((await app.inject({ method: 'GET', url: `/api/configuracoes/logo/${id}` })).statusCode).toBe(404);
  });
});
