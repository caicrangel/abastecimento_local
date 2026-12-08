import { describe, expect, it } from 'vitest';
import {
  instanteLocal,
  limitesFiltro,
  formatFiltroBR,
  RE_DATA_OU_DATAHORA,
  calcularLeitura,
  calcularRotulos,
  contarMovimentosEntre,
  dataLocalISO,
  diasSemAbastecer,
  movimentosSeguidosSemAbastecer,
  parseDecimalBR,
  situacaoAT,
  validarVolumes,
  verificarFechamento,
  type ItemConferencia,
} from '../src';

// Horário de Brasília = UTC-3 (sem horário de verão desde 2019)
const sp = (iso: string) => new Date(`${iso}-03:00`);

describe('data do movimento = dia local da abertura', () => {
  it.each([
    ['2026-12-07T17:00', '2026-12-07'],
    ['2026-12-07T23:59', '2026-12-07'],
    ['2026-12-08T00:30', '2026-12-08'],
    ['2027-01-01T02:00', '2027-01-01'],
  ])('%s → %s', (hora, esperado) => {
    expect(dataLocalISO(sp(hora))).toBe(esperado);
  });
});

describe('Δ roleta (RN-06)', () => {
  const ant = { roleta: 1000, data_referencia: '2026-12-07' };
  it('normal', () => {
    const r = calcularLeitura({ roleta: 1350, anterior: ant, saltoMax: 3000 });
    expect(r).toMatchObject({ ok: true, passageiros: 350, flags: [], parado: false, movimentos_acumulados: 1 });
  });
  it('menor bloqueia sem confirmação', () => {
    const r = calcularLeitura({ roleta: 10, anterior: ant, saltoMax: 3000 });
    expect(r.ok).toBe(false);
    expect(r.exigeConfirmacao).toBe('ROLETA_MENOR');
    expect(r.flags).toContain('ROLETA_MENOR');
    const c = calcularLeitura({ roleta: 10, anterior: ant, saltoMax: 3000, confirma: true });
    expect(c.ok).toBe(true);
    expect(c.passageiros).toBeNull();
  });
  it('salto pede confirmação', () => {
    const r = calcularLeitura({ roleta: 4001, anterior: ant, saltoMax: 3000 });
    expect(r.ok).toBe(false);
    expect(r.exigeConfirmacao).toBe('SALTO_ROLETA');
    expect(calcularLeitura({ roleta: 4000, anterior: ant, saltoMax: 3000 }).ok).toBe(true);
  });
  it('igual = parado', () => {
    const r = calcularLeitura({ roleta: 1000, anterior: ant, saltoMax: 3000 });
    expect(r).toMatchObject({ ok: true, parado: true, passageiros: 0 });
  });
  it('sem leitura anterior', () => {
    const r = calcularLeitura({ roleta: 500, anterior: null, saltoMax: 3000 });
    expect(r).toMatchObject({ ok: true, passageiros: null, roleta_anterior: null });
  });
  it('acumulado de 2+ movimentos', () => {
    const datas = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'];
    const n = contarMovimentosEntre(datas, '2026-12-05', '2026-12-08');
    expect(n).toBe(3);
    const r = calcularLeitura({ roleta: 2000, anterior: { roleta: 1000, data_referencia: '2026-12-05' }, movimentosEntre: n, saltoMax: 3000 });
    expect(r.movimentos_acumulados).toBe(3);
    expect(r.passageiros).toBe(1000);
  });
  it('Δ contra leitura de movimento anterior não abastecido (a leitura vale igual)', () => {
    // a leitura anterior vem de movimento_veiculos, independente da situação
    const r = calcularLeitura({ roleta: 1100, anterior: { roleta: 1000, data_referencia: '2026-12-07' }, saltoMax: 3000 });
    expect(r.passageiros).toBe(100);
  });
});

describe('volumes (RN-07)', () => {
  const base = { arla: 10, usaArla: true, tanqueDiesel: 300, tanqueArla: 40, dieselAltoPct: 95 };
  it('limite exato aceita com aviso', () => {
    const r = validarVolumes({ ...base, diesel: 300 });
    expect(r.erros).toEqual({});
    expect(r.flags).toContain('DIESEL_ALTO');
  });
  it('95% avisa', () => {
    const r = validarVolumes({ ...base, diesel: 285 });
    expect(r.flags).toContain('DIESEL_ALTO');
    expect(validarVolumes({ ...base, diesel: 284.9 }).flags).toEqual([]);
  });
  it('acima bloqueia', () => {
    expect(validarVolumes({ ...base, diesel: 300.1 }).erros.diesel).toBeTruthy();
  });
  it('diesel zero é inválido; ARLA zero é válido', () => {
    expect(validarVolumes({ ...base, diesel: 0 }).erros.diesel).toBeTruthy();
    expect(validarVolumes({ ...base, diesel: 100, arla: 0 }).erros).toEqual({});
  });
  it('ARLA acima do tanque bloqueia', () => {
    expect(validarVolumes({ ...base, diesel: 100, arla: 41 }).erros.arla).toBeTruthy();
  });
});

describe('fechamento (RN-09)', () => {
  const item = (o: Partial<ItemConferencia>): ItemConferencia => ({
    veiculo_id: Math.random().toString(),
    numero_ordem: '30101',
    situacao: 'ABASTECIDO',
    na_lista: true,
    usa_roleta: true,
    roleta: 100,
    roleta_nao_lida_motivo: null,
    ciencia_em: null,
    ...o,
  });
  it('recusado com 1 pendente', () => {
    const r = verificarFechamento([item({}), item({ situacao: 'PENDENTE', numero_ordem: '30102', roleta: null })]);
    expect(r.ok).toBe(false);
    expect(r.pendentes.map((p) => p.numero_ordem)).toEqual(['30102']);
  });
  it('aceito com abastecidos e não abastecidos com ciência', () => {
    const r = verificarFechamento([item({}), item({ situacao: 'NAO_ABASTECIDO', ciencia_em: new Date() })]);
    expect(r.ok).toBe(true);
  });
  it('recusa leitura faltando', () => {
    const r = verificarFechamento([item({ roleta: null })]);
    expect(r.ok).toBe(false);
    expect(r.leiturasFaltando).toHaveLength(1);
    expect(verificarFechamento([item({ roleta: null, roleta_nao_lida_motivo: 'Visor apagado' })]).ok).toBe(true);
  });
  it('máquinas fora da lista não bloqueiam', () => {
    expect(verificarFechamento([item({ na_lista: false, situacao: 'PENDENTE', usa_roleta: false })]).ok).toBe(true);
  });
});

describe('rótulos do quadro', () => {
  it('3 últimos dígitos e desempate', () => {
    const r = calcularRotulos([
      { id: 'a', numero_ordem: '30101', tipo: 'ONIBUS' },
      { id: 'b', numero_ordem: '30102', tipo: 'ONIBUS' },
      { id: 'c', numero_ordem: '31102', tipo: 'ONIBUS' },
      { id: 'd', numero_ordem: '90010', tipo: 'MAQUINA' },
    ]);
    expect(r.get('a')!.rotulo).toBe('101');
    expect(r.get('b')!.rotulo).toBe('0102');
    expect(r.get('c')!.rotulo).toBe('1102');
    expect(r.get('d')).toEqual({ rotulo: '90010', completo: true });
  });
});

describe('alertas (RN-10 / RN-11)', () => {
  it('dias sem abastecer e AT', () => {
    expect(diasSemAbastecer('2026-11-08', '2026-12-08')).toBe(30);
    expect(situacaoAT(30)).toBe('critico');
    expect(situacaoAT(25)).toBe('atencao');
    expect(situacaoAT(24)).toBe('ok');
    expect(situacaoAT(null)).toBe('ok');
  });
  it('movimentos seguidos sem abastecer', () => {
    expect(movimentosSeguidosSemAbastecer(['NAO_ABASTECIDO', 'NAO_ABASTECIDO', 'ABASTECIDO', 'NAO_ABASTECIDO'])).toBe(2);
    expect(movimentosSeguidosSemAbastecer(['ABASTECIDO', 'NAO_ABASTECIDO'])).toBe(0);
    expect(movimentosSeguidosSemAbastecer([null, 'NAO_ABASTECIDO', null, 'NAO_ABASTECIDO'])).toBe(2);
  });
});

describe('números pt-BR', () => {
  it.each([
    ['12,5', 12.5],
    ['1.234,5', 1234.5],
    ['12.5', 12.5],
    ['0', 0],
    ['', null],
    ['abc', null],
  ])('%s', (v, e) => expect(parseDecimalBR(v)).toBe(e));
});

describe('filtros com data e hora', () => {
  it('converte hora local de São Paulo para o instante certo', () => {
    expect(instanteLocal('2026-12-07T17:00').toISOString()).toBe('2026-12-07T20:00:00.000Z');
    expect(instanteLocal('2026-12-08T00:00').toISOString()).toBe('2026-12-08T03:00:00.000Z');
  });
  it('limites: só data pega o dia inteiro; com hora, até o fim daquele minuto', () => {
    const a = limitesFiltro('2026-12-07', '2026-12-07');
    expect(a.inicio.toISOString()).toBe('2026-12-07T03:00:00.000Z');
    expect(a.fim.toISOString()).toBe('2026-12-08T02:59:59.999Z');
    const b = limitesFiltro('2026-12-07T17:00', '2026-12-08T05:00');
    expect(b.inicio.toISOString()).toBe('2026-12-07T20:00:00.000Z');
    expect(b.fim.toISOString()).toBe('2026-12-08T08:00:59.999Z');
    expect(formatFiltroBR('2026-12-07T17:00')).toBe('07/12/2026 17:00');
    expect(RE_DATA_OU_DATAHORA.test('2026-12-07T17:00')).toBe(true);
    expect(RE_DATA_OU_DATAHORA.test('07/12/2026')).toBe(false);
  });
});
