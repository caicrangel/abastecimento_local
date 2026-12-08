import { describe, expect, it } from 'vitest';
import {
  CAMPOS_SISTEMA_PADRAO, CONFIG_PADRAO, comCamposEfetivos, configSchema, exigeCampo, mesclarConfig, migrarCamposAntigos, ordemEfetiva, pedeCampo, validarVolumes,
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

  it('diesel não desliga e roleta continua obrigatória', () => {
    const cfg = mesclarConfig(CONFIG_PADRAO, {
      campos_sistema: { ...CAMPOS_SISTEMA_PADRAO, diesel: { ...CAMPOS_SISTEMA_PADRAO.diesel, ativo: false, obrigatorio: false, tipos_veiculo: ['APOIO'] }, roleta: { ...CAMPOS_SISTEMA_PADRAO.roleta, obrigatorio: false } },
    });
    expect(cfg.campos_sistema.diesel).toMatchObject({ ativo: true, obrigatorio: true, tipos_veiculo: [] });
    expect(cfg.campos_sistema.roleta.obrigatorio).toBe(true);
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
});
