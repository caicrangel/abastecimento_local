import { describe, expect, it } from 'vitest';
import {
  alertasDoLancamento, validarFotosSistema, idCampoExtra, camposDoVeiculo, configDoDia, validarExtras, validarFotosExtras, diaDaSemana, textoDias, CAMPOS_SISTEMA_PADRAO, CONFIG_PADRAO, camposAConcluir, camposParaLancar, comCamposEfetivos, sufixoCampo, verificarFechamento, configSchema, exigeCampo, mesclarConfig, migrarCamposAntigos, ordemEfetiva, pedeCampo, validarVolumes,
} from '../src';

const onibus = { tipo: 'ONIBUS', usa_roleta: true, usa_arla: true };
const maquina = { tipo: 'MAQUINA', usa_roleta: false, usa_arla: false };

describe('campos do lançamento', () => {
  it('padrão mantém o comportamento de antes (roleta/ARLA pelo cadastro, foto obrigatória, km desligado)', () => {
    expect(pedeCampo(CONFIG_PADRAO, 'roleta', onibus)).toBe(true);
    expect(pedeCampo(CONFIG_PADRAO, 'roleta', maquina)).toBe(false);
    expect(pedeCampo(CONFIG_PADRAO, 'arla', onibus)).toBe(true);
    expect(exigeCampo(CONFIG_PADRAO, 'foto', maquina)).toBe(true);
    expect(pedeCampo(CONFIG_PADRAO, 'km', onibus)).toBe(false);
    expect(pedeCampo(CONFIG_PADRAO, 'diesel', maquina)).toBe(true);
  });

  it('tipos de veículo e campo desligado', () => {
    const cfg = mesclarConfig(CONFIG_PADRAO, {
      campos_sistema: { ...CAMPOS_SISTEMA_PADRAO, foto: { ...CAMPOS_SISTEMA_PADRAO.foto, tipos_veiculo: ['ONIBUS'] }, arla: { ...CAMPOS_SISTEMA_PADRAO.arla, ativo: false } },
    });
    expect(pedeCampo(cfg, 'foto', onibus)).toBe(true);
    expect(pedeCampo(cfg, 'foto', maquina)).toBe(false);
    expect(comCamposEfetivos(cfg, onibus).usa_arla).toBe(false);
  });

  it('diesel e roleta também podem ser desligados, opcionais e restritos a tipos', () => {
    const cfg = mesclarConfig(CONFIG_PADRAO, {
      campos_sistema: { ...CAMPOS_SISTEMA_PADRAO, diesel: { ...CAMPOS_SISTEMA_PADRAO.diesel, obrigatorio: false, tipos_veiculo: ['APOIO'] }, roleta: { ...CAMPOS_SISTEMA_PADRAO.roleta, obrigatorio: false } },
    });
    expect(cfg.campos_sistema.diesel).toMatchObject({ ativo: true, obrigatorio: false, tipos_veiculo: ['APOIO'] });
    expect(pedeCampo(cfg, 'diesel', onibus)).toBe(false);
    expect(exigeCampo(cfg, 'roleta', onibus)).toBe(false);
    expect(pedeCampo(cfg, 'roleta', onibus)).toBe(true);
    const off = mesclarConfig(CONFIG_PADRAO, { campos_sistema: { ...CAMPOS_SISTEMA_PADRAO, diesel: { ...CAMPOS_SISTEMA_PADRAO.diesel, ativo: false } } });
    expect(pedeCampo(off, 'diesel', maquina)).toBe(false);
    expect(configSchema.safeParse(cfg).success).toBe(true);
  });

  it('configuração antiga (exigir_foto / pedir_km) vira campos do sistema', () => {
    const m = migrarCamposAntigos({ exigir_foto: false, pedir_km: true });
    const cfg = mesclarConfig(CONFIG_PADRAO, m as never);
    expect(cfg.campos_sistema.foto.obrigatorio).toBe(false);
    expect(cfg.campos_sistema.km.ativo).toBe(true);
    // já migrado: não mexe
    expect(migrarCamposAntigos({ campos_sistema: 1, exigir_foto: true })).toEqual({ campos_sistema: 1, exigir_foto: true });
  });

  it('ordem: ignora ids desconhecidos e põe os que faltam no fim', () => {
    expect(ordemEfetiva(['sis:diesel', 'xyz', 'oleo'], [{ id: 'oleo' }, { id: 'horimetro' }])).toEqual([
      'sis:diesel', 'oleo', 'sis:roleta', 'sis:foto', 'sis:arla', 'sis:km', 'horimetro',
    ]);
  });

  it('ARLA opcional aceita vazio', () => {
    const base = { diesel: 100, arla: null, usaArla: true, tanqueDiesel: 300, tanqueArla: 40, dieselAltoPct: 95 };
    expect(validarVolumes(base).erros.arla).toBeTruthy();
    expect(validarVolumes({ ...base, arlaOpcional: true }).erros.arla).toBeUndefined();
  });

  it('diesel opcional ou não pedido aceita vazio; pedido e obrigatório não', () => {
    const base = { diesel: null, arla: 0, usaArla: true, tanqueDiesel: 300, tanqueArla: 40, dieselAltoPct: 95 };
    expect(validarVolumes(base).erros.diesel).toBeTruthy();
    expect(validarVolumes({ ...base, dieselOpcional: true }).erros.diesel).toBeUndefined();
    expect(validarVolumes({ ...base, usaDiesel: false }).erros.diesel).toBeUndefined();
    expect(validarVolumes({ ...base, diesel: 500, dieselOpcional: true }).erros.diesel).toBeTruthy();
  });
});

describe('exemplo (placeholder) dos campos', () => {
  it('padrão traz os exemplos e configuração salva antes deles recebe o padrão', () => {
    expect(CONFIG_PADRAO.campos_sistema.diesel.exemplo).toBe('0,0');
    const salvoAntigo = { campos_sistema: { diesel: { rotulo: 'Combustível', dica: '', ativo: true, obrigatorio: true, tipos_veiculo: [] } } };
    const c = mesclarConfig(CONFIG_PADRAO, salvoAntigo as never);
    expect(c.campos_sistema.diesel).toMatchObject({ rotulo: 'Combustível', exemplo: '0,0' });
    expect(c.campos_sistema.roleta.exemplo).toBe('000000');
    const vazio = mesclarConfig(CONFIG_PADRAO, { campos_sistema: { ...CONFIG_PADRAO.campos_sistema, arla: { ...CONFIG_PADRAO.campos_sistema.arla, exemplo: '' } } });
    expect(vazio.campos_sistema.arla.exemplo).toBe('');
  });

  it('"pode concluir depois": vazio vale na hora, mas conta como falta concluir e segura o fechamento', () => {
    const cfg = mesclarConfig(CONFIG_PADRAO, {
      campos_sistema: { ...CAMPOS_SISTEMA_PADRAO, diesel: { ...CAMPOS_SISTEMA_PADRAO.diesel, concluir_depois: true }, arla: { ...CAMPOS_SISTEMA_PADRAO.arla, concluir_depois: true } },
    });
    const csL = camposParaLancar(cfg.campos_sistema);
    expect(csL.diesel.obrigatorio).toBe(false);
    expect(csL.roleta.obrigatorio).toBe(true);
    expect(sufixoCampo(cfg.campos_sistema.diesel)).toBe(' (pode concluir depois)');
    expect(sufixoCampo(cfg.campos_sistema.roleta)).toBe('');
    const d = { diesel_l: null, arla_l: null, odometro_km: null, roleta: 10, roleta_nao_lida_motivo: null, sem_foto: false };
    expect(camposAConcluir(cfg, onibus, d)).toEqual(['arla', 'diesel']);
    expect(camposAConcluir(cfg, maquina, d)).toEqual(['diesel']);
    expect(camposAConcluir(cfg, onibus, { ...d, diesel_l: 50, arla_l: 0 })).toEqual([]);
    const item = { veiculo_id: 'x', numero_ordem: '1', situacao: 'ABASTECIDO' as const, na_lista: true, usa_roleta: true, roleta: 10, roleta_nao_lida_motivo: null };
    expect(verificarFechamento([{ ...item, a_concluir: ['diesel'] }])).toMatchObject({ ok: false, aConcluir: [{ numero_ordem: '1' }] });
    expect(verificarFechamento([{ ...item, a_concluir: [] }]).ok).toBe(true);
  });

  it('campo extra por dia da semana: dia do movimento, alerta e texto', () => {
    expect(diaDaSemana('2026-12-12')).toBe(6); // sábado
    expect(diaDaSemana('2026-12-13T00:00:00.000Z')).toBe(0);
    const agua = { id: 'agua', rotulo: 'Água conferida?', tipo: 'sim_nao' as const, obrigatorio: true, ativo: true, tipos_veiculo: ['ONIBUS' as const], unidade: '', dica: '', exemplo: '', opcoes: [], min: null, max: null, dias_semana: [6], alerta: 'Confira a água do reservatório.' };
    expect(camposDoVeiculo([agua], 'ONIBUS', 6)).toHaveLength(1);
    expect(camposDoVeiculo([agua], 'ONIBUS', 5)).toHaveLength(0);
    expect(camposDoVeiculo([agua], 'ONIBUS')).toHaveLength(1);
    const cfgAgua = { ...CONFIG_PADRAO, campos_extras: [agua] };
    expect(alertasDoLancamento(cfgAgua, onibus, 6)).toEqual([{ id: 'agua', rotulo: 'Água conferida?', texto: 'Confira a água do reservatório.' }]);
    expect(alertasDoLancamento(cfgAgua, { ...onibus, tipo: 'APOIO' }, 6)).toEqual([]);
    expect(alertasDoLancamento(cfgAgua, onibus, 5)).toEqual([]);
    expect(alertasDoLancamento({ ...cfgAgua, campos_extras: [{ ...agua, alerta: '' }] }, onibus, 6)).toEqual([]);
    expect(textoDias([6])).toBe('sábado');
    expect(textoDias([1, 3, 5])).toBe('seg, qua e sex');
    expect(textoDias([])).toBe('todos os dias');
  });

  it('dias da semana também nos campos do sistema: fora do dia o campo fica desligado', () => {
    const cfg = mesclarConfig(CONFIG_PADRAO, {
      campos_sistema: { ...CAMPOS_SISTEMA_PADRAO, arla: { ...CAMPOS_SISTEMA_PADRAO.arla, dias_semana: [1, 3], alerta: 'Complete o ARLA.' } },
    });
    expect(pedeCampo(configDoDia(cfg, 1), 'arla', onibus)).toBe(true);
    expect(pedeCampo(configDoDia(cfg, 2), 'arla', onibus)).toBe(false);
    expect(pedeCampo(configDoDia(cfg, 2), 'diesel', onibus)).toBe(true);
    expect(alertasDoLancamento(cfg, onibus, 3)).toEqual([{ id: 'sis:arla', rotulo: 'ARLA (L)', texto: 'Complete o ARLA.' }]);
    expect(alertasDoLancamento(cfg, maquina, 3)).toEqual([]); // máquina não usa ARLA
    expect(alertasDoLancamento(cfg, onibus, 4)).toEqual([]);
  });

  it('foto nos campos extras: obrigatória se o campo é obrigatório ou foi respondido; "Só foto" não tem valor', () => {
    const base = { ativo: true, tipos_veiculo: [], unidade: '', dica: '', exemplo: '', opcoes: [], min: null, max: null, dias_semana: [], alerta: '' };
    const agua = { ...base, id: 'agua', rotulo: 'Água', tipo: 'sim_nao' as const, obrigatorio: false, exigir_foto: true };
    const painel = { ...base, id: 'painel', rotulo: 'Painel', tipo: 'foto' as const, obrigatorio: true, exigir_foto: false };
    const nenhuma = () => false;
    expect(validarFotosExtras([agua, painel], 'ONIBUS', {}, nenhuma)).toEqual({ painel: 'Tire a foto: Painel.' });
    expect(validarFotosExtras([agua, painel], 'ONIBUS', { agua: 'sim' }, nenhuma)).toHaveProperty('agua');
    expect(validarFotosExtras([agua, painel], 'ONIBUS', { agua: 'sim' }, () => true)).toEqual({});
    expect(validarExtras([painel], 'ONIBUS', {})).toEqual({ valores: {}, erros: {} });
  });
});

describe('foto de contraprova nos campos do sistema', () => {
  it('cobra só dos campos com "Exigir foto" que foram preenchidos', () => {
    const cs = CAMPOS_SISTEMA_PADRAO;
    const cfg = { campos_sistema: { ...cs, roleta: { ...cs.roleta, exigir_foto: true }, foto: { ...cs.foto, exigir_foto: true }, diesel: { ...cs.diesel, exigir_foto: true } } };
    expect(validarFotosSistema(cfg, onibus, { roleta: 10, diesel_l: null }, () => false)).toEqual({ foto_roleta: 'Roleta: tire a foto para comprovar.' });
    expect(validarFotosSistema(cfg, onibus, { roleta: 10, diesel_l: 5 }, (k) => k === 'sis_roleta')).toEqual({ foto_diesel: 'Diesel (L): tire a foto para comprovar.' });
    expect(validarFotosSistema(cfg, maquina, { roleta: 10 }, () => false)).toEqual({});
    expect(validarFotosSistema(cfg, onibus, { roleta: 10, diesel_l: 5 }, () => false, ['diesel'])).toEqual({ foto_diesel: 'Diesel (L): tire a foto para comprovar.' });
  });
  it('id de campo criado não usa o prefixo reservado "sis_"', () => {
    expect(idCampoExtra('Sis roleta', [])).toBe('campo_sis_roleta');
  });
});
