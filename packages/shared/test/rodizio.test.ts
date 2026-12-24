import { describe, expect, it } from 'vitest';
import { aplicarRodizio, campoConferido, validarFotosExtras, devidoNoRodizio, diaDaSemana, distribuirRodizio, nomeSlot, slotDoDia, ultimaDataDoSlot, configDoDia, CAMPOS_SISTEMA_PADRAO, type CampoExtra } from '../src';

const campo = (p: Partial<CampoExtra> = {}): CampoExtra => ({
  id: 'agua', rotulo: 'Conferir água', tipo: 'sim_nao', obrigatorio: true, ativo: true, tipos_veiculo: [], unidade: '', dica: '', exemplo: '',
  opcoes: [], min: null, max: null, dias_semana: [6], alerta: '', exigir_foto: false,
  frequencia: 'rodizio', rodizio_ciclo: 7, rodizio_repescagem: true, rodizio_nao_pendente: true, rodizio_inicio: '2026-12-01', ...p,
});

describe('rodízio', () => {
  it('ciclo de 7 coincide com o dia da semana', () => {
    for (const d of ['2026-12-19', '2026-12-20', '2026-12-23', '2027-01-01']) expect(slotDoDia(d, 7)).toBe(diaDaSemana(d));
    expect(nomeSlot(6, 7)).toBe('sábado');
    expect(nomeSlot(2, 10)).toBe('dia 3 de 10');
    expect(ultimaDataDoSlot('2026-12-23', 6, 7)).toBe('2026-12-19'); // quarta → sábado anterior
    expect(ultimaDataDoSlot('2026-12-19', 6, 7)).toBe('2026-12-19');
  });

  it('pede no dia do veículo; atrasado até responder; volta ao dia fixo', () => {
    const c = campo();
    const s = (ultima: string | null) => ({ slot: 6, atribuido_em: '2026-12-01', ultima });
    expect(devidoNoRodizio(c, s('2026-12-12'), '2026-12-19')).toBe('dia'); // sábado
    expect(devidoNoRodizio(c, s('2026-12-19'), '2026-12-20')).toBeNull(); // conferido no sábado
    expect(devidoNoRodizio(c, s('2026-12-12'), '2026-12-21')).toBe('atrasado'); // não passou no sábado
    expect(devidoNoRodizio(c, s('2026-12-21'), '2026-12-23')).toBeNull(); // conferiu na segunda
    expect(devidoNoRodizio(c, s('2026-12-21'), '2026-12-26')).toBe('dia'); // próximo sábado
    expect(devidoNoRodizio(campo({ rodizio_repescagem: false }), s('2026-12-12'), '2026-12-21')).toBeNull();
  });

  it('nada fica atrasado antes do início do rodízio ou da entrada do veículo', () => {
    const s = { slot: 6, atribuido_em: '2026-12-01', ultima: null };
    expect(devidoNoRodizio(campo({ rodizio_inicio: '2026-12-21' }), s, '2026-12-23')).toBeNull();
    expect(devidoNoRodizio(campo(), { ...s, atribuido_em: '2026-12-22' }, '2026-12-23')).toBeNull();
    expect(devidoNoRodizio(campo(), s, '2026-12-23')).toBe('atrasado');
  });

  it('aplicarRodizio desliga quem não é do dia e avisa o atrasado; ignora os dias da semana', () => {
    const cfg = { campos_extras: [campo(), { ...campo({ id: 'pneu', frequencia: 'dias', dias_semana: [] }) }] };
    expect(configDoDia({ campos_sistema: CAMPOS_SISTEMA_PADRAO, ...cfg }, 2).campos_extras![0].ativo).toBe(true);
    expect(aplicarRodizio(cfg, {}).campos_extras![0].ativo).toBe(false);
    expect(aplicarRodizio(cfg, {}).campos_extras![1].ativo).toBe(true);
    const at = aplicarRodizio(cfg, { agua: 'atrasado' }, { agua: 6 }).campos_extras![0];
    expect(at.ativo).toBe(true);
    expect(at.dica).toContain('era de sábado');
  });

  it('"Não" fica pendente: só o "Sim" encerra e a foto é pedida só no "Sim"', () => {
    const c = campo({ exigir_foto: true });
    expect(campoConferido(c, { agua: false }, [])).toBe(false);
    expect(campoConferido(c, {}, ['agua'])).toBe(false);
    expect(campoConferido(c, { agua: true }, [])).toBe(true);
    const erros = (x: CampoExtra, v: unknown) => validarFotosExtras([x], 'ONIBUS', { agua: v }, () => false);
    expect(erros(c, false)).toEqual({});
    expect(erros(c, 'nao')).toEqual({});
    expect(erros(c, 'sim')).toHaveProperty('agua');
    expect(erros(c, undefined)).toHaveProperty('agua');
    // desligado, ou fora do rodízio: "Não" é uma resposta como as outras
    for (const x of [campo({ exigir_foto: true, rodizio_nao_pendente: false }), campo({ exigir_foto: true, frequencia: 'dias' })]) {
      expect(campoConferido(x, { agua: false }, [])).toBe(true);
      expect(erros(x, false)).toHaveProperty('agua');
    }
  });

  it('distribui por igual e por tipo, mantendo quem já tem dia', () => {
    const vs = Array.from({ length: 21 }, (_, i) => ({ id: `o${i}`, tipo: 'ONIBUS', numero_ordem: String(100 + i) }))
      .concat(Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, tipo: 'APOIO', numero_ordem: String(900 + i) })));
    const n = distribuirRodizio(vs, new Map([['o0', 3]]), 7);
    expect(n.has('o0')).toBe(false);
    const todos = new Map([...n, ['o0', 3] as [string, number]]);
    const cont = (f: (id: string) => boolean) => Array.from({ length: 7 }, (_, s) => [...todos].filter(([id, x]) => x === s && f(id)).length);
    expect(cont(() => true)).toEqual([4, 4, 4, 4, 4, 4, 4]);
    expect(cont((id) => id.startsWith('a'))).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });
});
