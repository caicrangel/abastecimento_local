import { describe, expect, it } from 'vitest';
import { camposExtrasSchema, formatarExtra, idCampoExtra, validarExtras, type CampoExtra } from '../src';

const base: Omit<CampoExtra, 'id' | 'rotulo' | 'tipo'> = { obrigatorio: false, ativo: true, tipos_veiculo: [], unidade: '', dica: '', exemplo: '', opcoes: [], min: null, max: null };
const campos: CampoExtra[] = [
  { ...base, id: 'km_extra', rotulo: 'Km', tipo: 'inteiro', obrigatorio: true, min: 0, max: 999999 },
  { ...base, id: 'lacre', rotulo: 'Lacre ok', tipo: 'sim_nao' },
  { ...base, id: 'oleo', rotulo: 'Óleo', tipo: 'opcoes', opcoes: ['OK', 'Baixo'], tipos_veiculo: ['ONIBUS'] },
  { ...base, id: 'off', rotulo: 'Desligado', tipo: 'texto', ativo: false, obrigatorio: true },
];

describe('campos extras', () => {
  it('converte, ignora desconhecidos/desativados e respeita o tipo do veículo', () => {
    expect(validarExtras(campos, 'ONIBUS', { km_extra: '1.234', lacre: 'não', oleo: 'OK', x: 1 })).toEqual({ valores: { km_extra: 1234, lacre: false, oleo: 'OK' }, erros: {} });
    expect(validarExtras(campos, 'MAQUINA', { km_extra: '5', oleo: 'qualquer' }).valores).toEqual({ km_extra: 5 });
  });
  it('acusa obrigatório, limite e opção inválida', () => {
    const r = validarExtras(campos, 'ONIBUS', { km_extra: '', oleo: 'Alto', lacre: 'talvez' });
    expect(Object.keys(r.erros).sort()).toEqual(['km_extra', 'lacre', 'oleo']);
    expect(validarExtras(campos, 'ONIBUS', { km_extra: '-1' }).erros.km_extra).toMatch(/mínimo/);
  });
  it('id estável sem acento e sem colisão; schema recusa ids repetidos', () => {
    expect(idCampoExtra('Nível do Óleo', [])).toBe('nivel_do_oleo');
    expect(idCampoExtra('Nível do Óleo', ['nivel_do_oleo'])).toBe('nivel_do_oleo_2');
    expect(camposExtrasSchema.safeParse([campos[0], campos[0]]).success).toBe(false);
  });
  it('formata para exibição', () => {
    expect(formatarExtra({ tipo: 'decimal', unidade: 'L' }, 2.5)).toBe('2,5 L');
    expect(formatarExtra(undefined, true)).toBe('Sim');
  });
});
