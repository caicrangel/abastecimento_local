import { useState } from 'react';
import {
  CAMPO_SISTEMA_INFO, DIAS_SEMANA_CURTO, DIAS_SEMANA_NOME, idCampoExtra, textoDias, ordemEfetiva, SIS, TIPO_CAMPO_EXTRA_LABEL, TIPO_LABEL, TIPOS_CAMPO_EXTRA, TIPOS_VEICULO,
  type CampoExtra, type CampoSistema, type CampoSistemaId, type Config, type TipoCampoExtra, type TipoVeiculo,
} from '@cbh/shared';
import { Sheet } from '../components/Sheet';
import { RodizioFrota } from '../components/RodizioFrota';
import { useApp } from '../lib/contexto';
import { IcDescer, IcLapis, IcLixo, IcMais, IcSubir } from '../components/Icones';
import { Grupo, Liga, Linha, ListaEditavel, Numero, Opcoes, type Setter } from './Configuracoes';

const NOVO_CAMPO = (id: string, rotulo: string): CampoExtra => ({ id, rotulo, tipo: 'texto', obrigatorio: false, ativo: true, tipos_veiculo: [], unidade: '', dica: '', exemplo: '', opcoes: [], min: null, max: null, dias_semana: [], alerta: '', exigir_foto: false, frequencia: 'dias', rodizio_ciclo: 7, rodizio_repescagem: true, rodizio_nao_pendente: true, rodizio_inicio: null });

type Linha =
  | { chave: string; sistema: true; id: CampoSistemaId; c: CampoSistema }
  | { chave: string; sistema: false; id: string; c: CampoExtra };

const vale = (tipos: TipoVeiculo[], t: TipoVeiculo | '') => !t || !tipos.length || tipos.includes(t);

function textoTipos(tipos: TipoVeiculo[]) {
  return tipos.length ? tipos.map((t) => TIPO_LABEL[t]).join(', ') : 'Todos';
}

/** Configurações → Lançamento: todos os campos do formulário do abastecedor numa lista só, na ordem em que aparecem. */
export function SecLancamento({ c, set }: { c: Config; set: Setter }) {
  const [filtro, setFiltro] = useState<TipoVeiculo | ''>('');
  const [editando, setEditando] = useState<string | null>(null);
  const [novo, setNovo] = useState('');
  const ordem = ordemEfetiva(c.ordem_campos, c.campos_extras);
  const linhas: Linha[] = ordem
    .map((chave): Linha | null => {
      if (chave.startsWith(SIS)) {
        const id = chave.slice(SIS.length) as CampoSistemaId;
        return { chave, sistema: true, id, c: c.campos_sistema[id] };
      }
      const e = c.campos_extras.find((x) => x.id === chave);
      return e ? { chave, sistema: false, id: e.id, c: e } : null;
    })
    .filter((l): l is Linha => !!l);

  const mover = (i: number, d: -1 | 1) => {
    const a = [...ordem];
    [a[i], a[i + d]] = [a[i + d], a[i]];
    set('ordem_campos', a);
  };
  const mudarSis = (id: CampoSistemaId, p: Partial<CampoSistema>) => set('campos_sistema', { ...c.campos_sistema, [id]: { ...c.campos_sistema[id], ...p } });
  const mudarExtra = (id: string, p: Partial<CampoExtra>) => set('campos_extras', c.campos_extras.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const ligar = (l: Linha, v: boolean) => (l.sistema ? mudarSis(l.id, { ativo: v }) : mudarExtra(l.id, { ativo: v }));
  const incluir = () => {
    const r = novo.trim();
    if (!r || c.campos_extras.length >= 20) return;
    const id = idCampoExtra(r, c.campos_extras.map((x) => x.id));
    set('campos_extras', [...c.campos_extras, NOVO_CAMPO(id, r)]);
    set('ordem_campos', [...ordem, id]);
    setNovo('');
    setEditando(id);
  };
  const excluir = (id: string) => {
    set('campos_extras', c.campos_extras.filter((x) => x.id !== id));
    set('ordem_campos', ordem.filter((x) => x !== id));
    setEditando(null);
  };
  const atual = linhas.find((l) => l.chave === editando || l.id === editando) ?? null;

  return (
    <>
      <section className="card overflow-hidden" data-testid="campos-lancamento">
        <div className="flex flex-wrap items-end gap-3 px-[var(--pad)] py-4 border-b border-line">
          <div className="flex-1 min-w-[min(100%,18rem)]">
            <h3 className="font-bold text-[1.05rem] leading-tight">Campos do lançamento</h3>
            <p className="text-sm text-muted mt-0.5">Tudo o que o abastecedor preenche ao abastecer, na ordem em que aparece. Toque em Editar para mudar nome, ajuda, obrigatoriedade e para quais veículos o campo é pedido.</p>
          </div>
          <div className="segmentado" aria-label="Ver como fica para">
            <button type="button" aria-pressed={filtro === ''} onClick={() => setFiltro('')}>Todos</button>
            {TIPOS_VEICULO.map((t) => <button key={t} type="button" aria-pressed={filtro === t} onClick={() => setFiltro(t)}>{TIPO_LABEL[t]}</button>)}
          </div>
        </div>
        <div className="tabela-wrap">
          <table className="tabela tabela-cards">
            <thead>
              <tr><th className="w-20">Ordem</th><th>Campo</th><th>Tipo de dado</th><th>Pedir para</th><th>Preenchimento</th><th>Ligado</th><th></th></tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => {
                const ligado = l.c.ativo;
                const valeTipo = vale(l.c.tipos_veiculo, filtro);
                const apagado = !ligado || !valeTipo;
                const tipoDado = l.sistema ? CAMPO_SISTEMA_INFO[l.id].tipo + (l.id !== 'foto' && l.c.exigir_foto ? ' + foto' : '') : TIPO_CAMPO_EXTRA_LABEL[l.c.tipo] + (l.c.unidade ? ` (${l.c.unidade})` : '') + (l.c.tipo !== 'foto' && l.c.exigir_foto ? ' + foto' : '');
                const depois = l.sistema && 'concluir_depois' in l.c && l.c.concluir_depois;
                const preench = !l.c.obrigatorio ? 'Opcional' : depois ? 'Obrigatório, pode concluir depois' : l.sistema && l.id === 'roleta' ? 'Obrigatório (ou “não consegui ler”)' : 'Obrigatório';
                const sufixoCadastro = l.sistema && (l.id === 'roleta' || l.id === 'arla') ? ' · conforme o cadastro do veículo' : '';
                return (
                  <tr key={l.chave} className={apagado ? 'opacity-55' : ''} data-testid={`linha-campo-${l.id}`}>
                    <td className="cel-acoes !flex-nowrap">
                      <span className="inline-flex gap-1">
                        <button type="button" className="btn btn-ghost btn-sm btn-icone" disabled={i === 0} onClick={() => mover(i, -1)} aria-label={`Subir ${l.c.rotulo}`}><IcSubir tamanho={18} /></button>
                        <button type="button" className="btn btn-ghost btn-sm btn-icone" disabled={i === linhas.length - 1} onClick={() => mover(i, 1)} aria-label={`Descer ${l.c.rotulo}`}><IcDescer tamanho={18} /></button>
                      </span>
                    </td>
                    <td className="cel-titulo !text-base">
                      <span className="min-w-0">
                        <b>{l.c.rotulo || 'Sem nome'}</b>{' '}
                        <span className={`pill ${l.sistema ? 'pill-muted' : 'pill-warn'} !text-[0.7rem] align-middle`}>{l.sistema ? 'do sistema' : 'criado aqui'}</span>
                        <span className="sub">{l.sistema ? CAMPO_SISTEMA_INFO[l.id].alimenta : l.c.dica || (l.c.tipo === 'opcoes' ? l.c.opcoes.join(' / ') : '')}</span>
                      </span>
                    </td>
                    <td data-rotulo="Tipo de dado">{tipoDado}</td>
                    <td data-rotulo="Pedir para">{textoTipos(l.c.tipos_veiculo)}<span className="sub">{[sufixoCadastro.replace(' · ', ''), !l.sistema && l.c.frequencia === 'rodizio' ? `rodízio ${(l.c.rodizio_ciclo ?? 7) === 7 ? 'semanal' : `de ${l.c.rodizio_ciclo} dias`}` : l.c.dias_semana?.length ? `só ${textoDias(l.c.dias_semana)}` : '', l.c.alerta ? 'com alerta' : ''].filter(Boolean).join(' · ')}</span></td>
                    <td data-rotulo="Preenchimento">{preench}</td>
                    <td data-rotulo="Ligado">
                      <label className="interruptor">
                        <input type="checkbox" checked={ligado} onChange={(e) => ligar(l, e.target.checked)} aria-label={`${l.c.rotulo} ligado`} data-testid={`ligar-campo-${l.id}`} />
                      </label>
                    </td>
                    <td className="text-right cel-acoes">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditando(l.chave)} data-testid={`editar-campo-${l.id}`}><IcLapis tamanho={16} /> Editar</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <form className="flex flex-wrap gap-2 px-[var(--pad)] py-4 border-t border-line" onSubmit={(e) => { e.preventDefault(); incluir(); }}>
          <input className="input !min-h-11 flex-1 min-w-[min(100%,16rem)]" placeholder="Nome do novo campo (ex.: Nível do óleo, Horímetro)" value={novo} maxLength={60} onChange={(e) => setNovo(e.target.value)} disabled={c.campos_extras.length >= 20} data-testid="novo-campo-extra" />
          <button className="btn btn-ghost" disabled={!novo.trim() || c.campos_extras.length >= 20} data-testid="incluir-campo-extra"><IcMais /> Novo campo</button>
          <p className="basis-full text-xs text-muted">Os campos do sistema podem ser renomeados, reordenados e desligados; os criados aqui também podem ser excluídos. Lançamentos já feitos guardam o que foi preenchido.</p>
        </form>
      </section>

      <Grupo titulo="Ao salvar o lançamento">
        <Liga rotulo="Tela de conferência" dica="Mostra um resumo grande antes de gravar" valor={c.confirmar_antes_de_salvar} aoMudar={(v) => set('confirmar_antes_de_salvar', v)} />
        <Liga rotulo="Funcionar sem internet" dica="Guarda no aparelho e envia quando a rede voltar" valor={c.fila_offline} aoMudar={(v) => set('fila_offline', v)} />
        <Linha rotulo="Atualizar o quadro a cada"><Numero valor={c.intervalo_atualizacao_s} min={3} max={120} aoMudar={(v) => set('intervalo_atualizacao_s', v)} sufixo="segundos" /></Linha>
      </Grupo>

      {atual && (
        <Sheet aberto aoFechar={() => setEditando(null)} largo titulo={<>{atual.c.rotulo || 'Novo campo'} <span className="pill pill-muted align-middle">{atual.sistema ? 'do sistema' : 'criado aqui'}</span></>} id="editar-campo">
          {atual.sistema ? (
            <EditarSistema id={atual.id} campo={atual.c} c={c} set={set} mudar={(p) => mudarSis(atual.id, p)} />
          ) : (
            <EditarExtra campo={atual.c} mudar={(p) => mudarExtra(atual.id, p)} aoExcluir={() => { if (confirm(`Excluir "${atual.c.rotulo}"? Os valores já lançados continuam gravados, mas deixam de aparecer com este nome. Para só parar de pedir, desligue o campo.`)) excluir(atual.id); }} />
          )}
          <div className="flex items-center gap-3 mt-5">
            <p className="text-sm text-muted flex-1">As mudanças valem depois de <b>Salvar</b> na barra de baixo.</p>
            <button type="button" className="btn btn-primary" disabled={!atual.c.rotulo.trim()} onClick={() => setEditando(null)} data-testid="fechar-campo">Pronto</button>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Dias da semana em que o campo é pedido e o alerta ao abrir o lançamento (campos do sistema e criados). */
function DiasEAlerta({ dias, alerta, mudar, semDias }: { dias: number[]; alerta: string; mudar: (p: { dias_semana?: number[]; alerta?: string }) => void; semDias?: boolean }) {
  return (
    <>
      {!semDias && <div className="filtro"><span>Dias da semana</span>
        <DiasSemana dias={dias} aoMudar={(d) => mudar({ dias_semana: d })} />
        <p className="text-xs text-muted">
          {dias.length ? <>Pedido só {textoDias(dias)}; nos outros dias o campo não aparece.</> : 'Pedido todos os dias.'} Vale o dia do movimento (o plantão que passa da meia-noite continua no dia em que começou).
        </p>
      </div>}
      <label className="filtro"><span>Alerta ao abrir o lançamento (opcional)</span>
        <textarea className="input" rows={2} maxLength={300} value={alerta} placeholder="ex.: Confira a água do reservatório antes de abastecer." onChange={(e) => mudar({ alerta: e.target.value })} data-testid="cfg-campo-alerta" />
        <span className="text-xs text-muted font-normal">Aparece numa janela quando o abastecedor abre o lançamento do veículo, {semDias ? 'quando o campo é pedido para ele' : 'nos dias em que o campo vale'}. Depois do OK, o lançamento segue normal.</span>
      </label>
    </>
  );
}

function DiasSemana({ dias, aoMudar }: { dias: number[]; aoMudar: (d: number[]) => void }) {
  const todos = !dias.length;
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Dias da semana" data-testid="cfg-campo-dias">
      <button type="button" className="chip" aria-pressed={todos} onClick={() => aoMudar([])}>Todos os dias</button>
      {DIAS_SEMANA_CURTO.map((nome, d) => {
        const marcado = !todos && dias.includes(d);
        return (
          <button type="button" key={d} className="chip" aria-pressed={marcado} aria-label={DIAS_SEMANA_NOME[d]}
            onClick={() => {
              const prox = marcado ? dias.filter((x) => x !== d) : [...dias, d].sort((a, b) => a - b);
              aoMudar(prox.length === 7 ? [] : prox);
            }}
          >{nome}</button>
        );
      })}
    </div>
  );
}

function PedirPara({ tipos, aoMudar }: { tipos: TipoVeiculo[]; aoMudar: (t: TipoVeiculo[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {TIPOS_VEICULO.map((t) => {
        const marcado = !tipos.length || tipos.includes(t);
        return (
          <button type="button" key={t} className="chip" aria-pressed={marcado}
            onClick={() => {
              const base = tipos.length ? tipos : [...TIPOS_VEICULO];
              const prox = marcado ? base.filter((x) => x !== t) : [...base, t];
              if (!prox.length) return;
              aoMudar(prox.length === TIPOS_VEICULO.length ? [] : prox);
            }}
          >{TIPO_LABEL[t]}</button>
        );
      })}
    </div>
  );
}

function EditarSistema({ id, campo, c, set, mudar }: { id: CampoSistemaId; campo: CampoSistema; c: Config; set: Setter; mudar: (p: Partial<CampoSistema>) => void }) {
  const info = CAMPO_SISTEMA_INFO[id];
  return (
    <div className="flex flex-col gap-4" data-testid={`cfg-sis-${id}`}>
      <p className="rounded-[var(--r-sm)] border-l-4 border-accent bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] p-3 text-sm">
        <b>{info.tipo}.</b> Alimenta: {info.alimenta}. Dá para renomear, mudar a ordem, escolher para quais veículos, deixar opcional e desligar; o tipo de dado não muda.
      </p>
      <label className="filtro"><span>Nome na tela</span>
        <input className="input" value={campo.rotulo} maxLength={40} onChange={(e) => mudar({ rotulo: e.target.value })} data-testid="cfg-sis-rotulo" />
      </label>
      {id !== 'foto' && (
        <label className="filtro"><span>Exemplo dentro do campo (aparece apagado enquanto está vazio)</span>
          <input className="input" value={campo.exemplo ?? ''} maxLength={30} placeholder="ex.: 0,0" onChange={(e) => mudar({ exemplo: e.target.value })} data-testid="cfg-sis-exemplo" />
        </label>
      )}
      <label className="filtro"><span>Texto de ajuda (opcional, aparece embaixo do campo)</span>
        <input className="input" value={campo.dica} maxLength={120} onChange={(e) => mudar({ dica: e.target.value })} />
      </label>
      <div className="filtro"><span>Pedir para</span>
        <PedirPara tipos={campo.tipos_veiculo} aoMudar={(t) => mudar({ tipos_veiculo: t })} />
        {(id === 'roleta' || id === 'arla') && <p className="text-xs text-muted">Além do tipo, vale o cadastro de cada veículo (“{id === 'roleta' ? 'Tem roleta' : 'Usa ARLA'}”), para exceções como ônibus sem catraca.</p>}
      </div>
      <DiasEAlerta dias={campo.dias_semana ?? []} alerta={campo.alerta ?? ''} mudar={mudar} />
      <div className="filtro"><span>Preenchimento</span>
        <Opcoes
          nome="Preenchimento"
          valor={!campo.obrigatorio ? 'n' : campo.concluir_depois ? 'd' : 's'}
          opcoes={[['s', 'Obrigatório'], ['d', 'Obrigatório, pode concluir depois'], ['n', 'Opcional']]}
          aoMudar={(v) => mudar({ obrigatorio: v !== 'n', concluir_depois: v === 'd' })}
        />
        {campo.obrigatorio && campo.concluir_depois && (
          <p className="text-xs text-muted" data-testid="explica-concluir">
            Pode ficar em branco na hora de lançar (ex.: anotado só no fim do abastecimento). O veículo fica <b className="text-conc">laranja</b> no quadro, com o botão “Concluir lançamento”, e o movimento só fecha depois de completar.
          </p>
        )}
        {id === 'roleta' && (
          <p className="text-xs text-muted">
            {campo.obrigatorio && campo.concluir_depois
              ? 'Ao concluir, anota a leitura ou marca “não consegui ler” com um motivo.'
              : campo.obrigatorio
              ? 'Obrigatória: o abastecedor anota a leitura ou marca “não consegui ler” com um motivo, e o movimento só fecha com todas as leituras.'
              : 'Opcional: pode ficar em branco; o fechamento não cobra a leitura.'}
          </p>
        )}
        {!campo.obrigatorio && info.opcional && id !== 'roleta' && <p className="text-xs text-muted">{info.opcional}</p>}
      </div>
      {id === 'roleta' && (
        <>
          <div className="filtro"><span>Motivos de “não consegui ler”</span>
            <ListaEditavel tipo="texto" itens={c.motivos_roleta_nao_lida} max={20} placeholder="Novo motivo" aoMudar={(v) => set('motivos_roleta_nao_lida', v)} testid="motivos-roleta" />
          </div>
          <Linha rotulo="Salto máximo entre leituras" dica="Acima disso, pede confirmação da leitura">
            <Numero valor={c.roleta_salto_max} min={1} max={1000000} aoMudar={(v) => set('roleta_salto_max', v)} sufixo="passageiros" />
          </Linha>
        </>
      )}
      {id === 'arla' && (
        <div className="filtro"><span>Atalhos de litros (até 8 botões)</span>
          <ListaEditavel tipo="numero" itens={c.atalhos_arla} max={8} placeholder="Litros (ex.: 15)" aoMudar={(v) => set('atalhos_arla', v)} testid="atalhos-arla" />
        </div>
      )}
      {id !== 'foto' && (
        <Liga
          rotulo="Exigir foto"
          dica="Quando o valor for digitado, pede uma foto para comprovar (contraprova)"
          valor={!!campo.exigir_foto}
          aoMudar={(v) => mudar({ exigir_foto: v })}
          testid="cfg-sis-exigir-foto"
        />
      )}
      <Liga rotulo="Campo ligado" dica="Desligado, deixa de ser pedido" valor={campo.ativo} aoMudar={(v) => mudar({ ativo: v })} testid="cfg-sis-ativo" />
      {!campo.ativo && <p className="rounded-[var(--r-sm)] border-l-4 border-bad bg-[color-mix(in_srgb,var(--bad)_9%,var(--surface))] p-3 text-sm">{info.desligar} O histórico já gravado continua.</p>}
    </div>
  );
}

const CICLOS: [number, string][] = [[7, '1 vez por semana'], [14, 'A cada 2 semanas'], [5, 'A cada 5 dias'], [10, 'A cada 10 dias']];

/** Quando o campo criado é pedido: nos dias da semana (todos os veículos) ou em rodízio (cada veículo no seu dia). */
function QuandoPedir({ c, mudar }: { c: CampoExtra; mudar: (p: Partial<CampoExtra>) => void }) {
  const { config } = useApp();
  const salvo = config.campos_extras.find((x) => x.id === c.id);
  // a divisão vem do servidor: só aparece depois de salvar o rodízio (e com o mesmo ciclo)
  const divisaoValida = salvo?.frequencia === 'rodizio' && salvo.ativo && salvo.rodizio_ciclo === c.rodizio_ciclo && c.frequencia === 'rodizio';
  const [verDivisao, setVerDivisao] = useState(false);
  const ciclo = c.rodizio_ciclo ?? 7;
  return (
    <div className="filtro" data-testid="cfg-extra-quando">
      <span>Quando pedir</span>
      <Opcoes
        nome="Quando pedir"
        valor={c.frequencia ?? 'dias'}
        opcoes={[['dias', 'Nos dias da semana'], ['rodizio', 'Rodízio: frota dividida pelos dias']]}
        aoMudar={(v) => mudar({ frequencia: v })}
      />
      {c.frequencia === 'rodizio' && (
        <div className="flex flex-col gap-3 mt-1 rounded-[var(--r-sm)] border border-[var(--border)] p-3">
          <p className="text-sm">
            Cada veículo tem o <b>seu dia</b> e a frota é dividida por igual (também por tipo). Em {ciclo === 7 ? 'uma semana' : `${ciclo} dias`} todos passam pela conferência, sem pesar numa noite só.
          </p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cada veículo">
            {(CICLOS.some(([n]) => n === ciclo) ? CICLOS : [...CICLOS, [ciclo, `A cada ${ciclo} dias`] as [number, string]]).map(([n, t]) => (
              <button key={n} type="button" role="radio" className="chip" aria-checked={ciclo === n} aria-pressed={ciclo === n} onClick={() => mudar({ rodizio_ciclo: n })} data-testid={`cfg-rodizio-ciclo-${n}`}>{t}</button>
            ))}
          </div>
          <Liga
            rotulo="Repescagem"
            dica="Se o veículo não passar no dia dele (fora, manutenção, não abasteceu), o campo é pedido no próximo lançamento, como atrasado. Depois ele volta ao dia fixo."
            valor={c.rodizio_repescagem !== false}
            aoMudar={(v) => mudar({ rodizio_repescagem: v })}
            testid="cfg-rodizio-repescagem"
          />
          {c.tipo === 'sim_nao' && (
            <Liga
              rotulo="“Não” deixa pendente"
              dica="Se responder Não no lançamento (ex.: esperar esfriar), o veículo continua em destaque no painel até alguém voltar nele e marcar Sim. A foto, se exigida, é pedida só no Sim."
              valor={c.rodizio_nao_pendente !== false}
              aoMudar={(v) => mudar({ rodizio_nao_pendente: v })}
              testid="cfg-rodizio-nao-pendente"
            />
          )}
          {divisaoValida ? (
            verDivisao ? <RodizioFrota campoId={c.id} /> : <button type="button" className="btn btn-soft self-start" onClick={() => setVerDivisao(true)} data-testid="cfg-rodizio-ver">Ver a divisão da frota</button>
          ) : (
            <p className="text-xs text-muted" data-testid="cfg-rodizio-salvar">Ao salvar, a frota é dividida e o rodízio começa no dia de hoje (ninguém começa atrasado). Depois dá para ver e ajustar o dia de cada veículo aqui.</p>
          )}
        </div>
      )}
    </div>
  );
}

function EditarExtra({ campo: c, mudar, aoExcluir }: { campo: CampoExtra; mudar: (p: Partial<CampoExtra>) => void; aoExcluir: () => void }) {
  const numero = (t: string) => (t.trim() === '' ? null : Number(t.replace(',', '.')));
  return (
    <div className="flex flex-col gap-4" data-testid={`cfg-extra-${c.id}`}>
      <label className="filtro"><span>Nome na tela</span>
        <input className="input" value={c.rotulo} maxLength={60} placeholder="Nome do campo" onChange={(e) => mudar({ rotulo: e.target.value })} />
      </label>
      {!c.rotulo.trim() && <p className="campo-erro -mt-2">Dê um nome ao campo.</p>}
      <div className="grid gap-3 tab:grid-cols-2">
        <label className="filtro"><span>Tipo de dado</span>
          <select className="input" value={c.tipo} onChange={(e) => mudar({ tipo: e.target.value as TipoCampoExtra })} data-testid="cfg-extra-tipo">
            {TIPOS_CAMPO_EXTRA.map((t) => <option key={t} value={t}>{TIPO_CAMPO_EXTRA_LABEL[t]}</option>)}
          </select>
        </label>
        {(c.tipo === 'inteiro' || c.tipo === 'decimal') && (
          <label className="filtro"><span>Unidade (ex.: L, km, h, %)</span>
            <input className="input" value={c.unidade} maxLength={12} onChange={(e) => mudar({ unidade: e.target.value })} />
          </label>
        )}
      </div>
      {(c.tipo === 'inteiro' || c.tipo === 'decimal') && (
        <div className="grid gap-3 grid-cols-2">
          <label className="filtro"><span>Mínimo</span>
            <input className="input" inputMode="decimal" defaultValue={c.min ?? ''} placeholder="sem limite" onBlur={(e) => mudar({ min: numero(e.target.value) })} />
          </label>
          <label className="filtro"><span>Máximo</span>
            <input className="input" inputMode="decimal" defaultValue={c.max ?? ''} placeholder="sem limite" onBlur={(e) => mudar({ max: numero(e.target.value) })} />
          </label>
        </div>
      )}
      {c.tipo === 'opcoes' && (
        <div className="filtro"><span>Opções (mínimo 2)</span>
          <ListaEditavel tipo="texto" itens={c.opcoes} max={20} placeholder="Nova opção" aoMudar={(v) => mudar({ opcoes: v })} testid="cfg-extra-opcoes" />
          {c.opcoes.length < 2 && <p className="campo-erro">Inclua pelo menos 2 opções.</p>}
        </div>
      )}
      {c.tipo !== 'sim_nao' && c.tipo !== 'opcoes' && c.tipo !== 'foto' && (
        <label className="filtro"><span>Exemplo dentro do campo (aparece apagado enquanto está vazio)</span>
          <input className="input" value={c.exemplo ?? ''} maxLength={30} placeholder={c.tipo === 'decimal' ? 'ex.: 0,0' : c.tipo === 'inteiro' ? 'ex.: 0' : 'ex.: Nível normal'} onChange={(e) => mudar({ exemplo: e.target.value })} data-testid="cfg-extra-exemplo" />
        </label>
      )}
      <label className="filtro"><span>Texto de ajuda (opcional, aparece embaixo do campo)</span>
        <input className="input" value={c.dica} maxLength={120} onChange={(e) => mudar({ dica: e.target.value })} />
      </label>
      <div className="filtro"><span>Pedir para</span>
        <PedirPara tipos={c.tipos_veiculo} aoMudar={(t) => mudar({ tipos_veiculo: t })} />
      </div>
      <QuandoPedir c={c} mudar={mudar} />
      <DiasEAlerta dias={c.dias_semana ?? []} alerta={c.alerta ?? ''} mudar={mudar} semDias={c.frequencia === 'rodizio'} />
      <div className="grid gap-2 tab:grid-cols-2">
        <Liga rotulo="Obrigatório" valor={c.obrigatorio} aoMudar={(v) => mudar({ obrigatorio: v })} testid="cfg-extra-obrigatorio" />
        {c.tipo !== 'foto' && (
          <Liga
            rotulo="Exigir foto"
            dica={c.obrigatorio ? 'Além da resposta, pede uma foto para comprovar' : 'Quando o campo for respondido, pede uma foto para comprovar'}
            valor={!!c.exigir_foto}
            aoMudar={(v) => mudar({ exigir_foto: v })}
            testid="cfg-extra-exigir-foto"
          />
        )}
        <Liga rotulo="Campo ligado" dica="Desligado, deixa de ser pedido" valor={c.ativo} aoMudar={(v) => mudar({ ativo: v })} testid="cfg-extra-ativo" />
      </div>
      <button type="button" className="btn btn-ghost text-bad self-start" onClick={aoExcluir} data-testid="excluir-campo"><IcLixo tamanho={18} /> Excluir campo</button>
    </div>
  );
}
