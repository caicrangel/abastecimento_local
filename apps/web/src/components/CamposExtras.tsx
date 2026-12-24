import { useEffect, useMemo, useState } from 'react';
import { camposDoVeiculo, formatarExtra, naoFicaPendente, pedeFotoAgora, validarExtras, type CampoExtra, type ValoresExtras } from '@cbh/shared';
import { useApp } from '../lib/contexto';
import { comprimirFoto } from '../lib/foto';
import { IcCamera } from './Icones';
import { Campo, Info } from './Campos';

/** Valores do formulário: sempre texto (o servidor converte). */
export type EstadoExtras = Record<string, string>;

export const extrasVazios = (): EstadoExtras => ({});

/** Valores já gravados → texto do formulário (correção). */
export function extrasParaForm(v: ValoresExtras | undefined | null): EstadoExtras {
  return Object.fromEntries(Object.entries(v ?? {}).map(([k, x]) => [k, typeof x === 'boolean' ? (x ? 'sim' : 'nao') : typeof x === 'number' ? String(x).replace('.', ',') : String(x)]));
}

/** Valida no aparelho (mesma regra do servidor) e devolve o que enviar. */
export function checarExtrasForm(campos: CampoExtra[], tipoVeiculo: string, e: EstadoExtras, diaSemana?: number) {
  return validarExtras(campos, tipoVeiculo, e, diaSemana);
}

/** Fotos dos campos extras no formulário: novas (Blob) por id do campo. */
export type FotosForm = Record<string, Blob>;

interface PropsFotos {
  fotos?: FotosForm;
  /** sem esta função os campos não mostram o botão de foto (e os "Só foto" não aparecem) */
  setFoto?: (id: string, b: Blob | null) => void;
  /** foto já gravada (correção): miniatura atual */
  fotoAtual?: (id: string) => string | null;
}

/** Campos extras configurados pelo admin, para o tipo do veículo. */
export function CamposExtras({ campos, tipoVeiculo, valores, set, erros = {}, prefixo = 'extra', diaSemana, fotos = {}, setFoto, fotoAtual }: { campos: CampoExtra[]; tipoVeiculo: string; valores: EstadoExtras; set: (v: EstadoExtras) => void; erros?: Record<string, string>; prefixo?: string; diaSemana?: number } & PropsFotos) {
  const lista = camposDoVeiculo(campos, tipoVeiculo, diaSemana).filter((c) => c.tipo !== 'foto' || setFoto);
  if (!lista.length) return null;
  const mudar = (id: string, v: string) => set({ ...valores, [id]: v });
  return (
    <>
      {lista.map((c) => {
        const id = `${prefixo}-${c.id}`;
        const v = valores[c.id] ?? '';
        const erro = erros[c.id] || erros[`extra_${c.id}`];
        const rotulo = (
          <>
            {c.rotulo}
            {c.unidade && <span className="text-muted font-normal"> ({c.unidade})</span>}
            {!c.obrigatorio && <span className="text-muted font-normal"> (opcional)</span>}
          </>
        );
        const foto = setFoto && pedeFotoAgora(c, v) ? (
          <FotoExtra
            id={`${id}-foto`}
            campo={c.id}
            rotulo={c.tipo === 'foto' ? null : `Foto para comprovar: ${c.rotulo}`}
            blob={fotos[c.id] ?? null}
            atual={fotoAtual?.(c.id) ?? null}
            erro={!!erro}
            set={(b) => setFoto(c.id, b)}
          />
        ) : null;
        if (c.tipo === 'foto') {
          return (
            <section key={c.id} data-testid={`campo-extra-${c.id}`}>
              <span className="campo-label">{rotulo}</span>
              {foto}
              {erro ? <p className="campo-erro" role="alert">{erro}</p> : c.dica ? <p className="campo-dica">{c.dica}</p> : null}
            </section>
          );
        }
        if (c.tipo === 'sim_nao' || (c.tipo === 'opcoes' && c.opcoes.length <= 6)) {
          const ops: [string, string][] = c.tipo === 'sim_nao' ? [['sim', 'Sim'], ['nao', 'Não']] : c.opcoes.map((o) => [o, o]);
          return (
            <section key={c.id} data-testid={`campo-extra-${c.id}`} className="flex flex-col gap-2">
              <div role="group" aria-labelledby={`${id}-r`}>
                <span className="campo-label" id={`${id}-r`}>{rotulo}</span>
                <div className="flex flex-wrap gap-2">
                  {ops.map(([val, txt]) => (
                    <button type="button" key={val} className="chip flex-1 justify-center min-h-12 !text-base" aria-pressed={v === val} onClick={() => mudar(c.id, v === val && !c.obrigatorio ? '' : val)}>{txt}</button>
                  ))}
                </div>
              </div>
              {v === 'nao' && naoFicaPendente(c) && (
                <p className="aviso-conferir" data-testid={`aviso-pendente-${c.id}`}>Pode salvar. O veículo continua em destaque no painel até você voltar nele e marcar <b>Sim</b>.</p>
              )}
              {foto}
              {erro ? <p className="campo-erro" role="alert">{erro}</p> : c.dica ? <p className="campo-dica">{c.dica}</p> : null}
            </section>
          );
        }
        return (
          <section key={c.id} data-testid={`campo-extra-${c.id}`} className="flex flex-col gap-2">
            <Campo rotulo={rotulo} htmlFor={id} erro={erro} dica={c.dica || undefined}>
              {c.tipo === 'opcoes' ? (
                <select id={id} className="input input-grande" value={v} onChange={(e) => mudar(c.id, e.target.value)} aria-invalid={!!erro}>
                  <option value="">Escolha…</option>
                  {c.opcoes.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input
                  id={id}
                  className={`input ${c.tipo === 'texto' ? '' : 'input-grande'}`}
                  inputMode={c.tipo === 'inteiro' ? 'numeric' : c.tipo === 'decimal' ? 'decimal' : 'text'}
                  autoComplete="off"
                  maxLength={c.tipo === 'texto' ? 200 : 20}
                  placeholder={c.exemplo || undefined}
                  value={v}
                  onChange={(e) => mudar(c.id, c.tipo === 'inteiro' ? e.target.value.replace(/[^\d-]/g, '') : e.target.value)}
                  aria-invalid={!!erro}
                />
              )}
            </Campo>
            {foto}
          </section>
        );
      })}
    </>
  );
}

/** Botão de foto de um campo extra, com prévia (comprime no aparelho como a foto do odômetro). */
export function FotoExtra({ id, campo, rotulo, blob, atual, erro, set }: { id: string; campo: string; rotulo: string | null; blob: Blob | null; atual: string | null; erro: boolean; set: (b: Blob | null) => void }) {
  const { config } = useApp();
  const [processando, setProcessando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const aoEscolher = async (f: File | undefined) => {
    if (!f) return;
    setProcessando(true);
    setFalhou(false);
    try {
      set(await comprimirFoto(f, config.foto_lado_max_px, config.foto_qualidade));
    } catch {
      setFalhou(true);
    } finally {
      setProcessando(false);
    }
  };
  const previa = url ?? atual;
  return (
    <div>
      {rotulo && <span className="text-sm font-semibold text-muted block mb-1">{rotulo}</span>}
      <input type="file" accept="image/*" capture="environment" className="sr-only" id={id} onChange={(e) => { void aoEscolher(e.target.files?.[0]); e.target.value = ''; }} data-testid={`foto-extra-${campo}`} />
      {previa ? (
        <div className="flex items-center gap-3">
          <img src={previa} alt="" className={`w-28 h-20 object-cover rounded-[var(--r-sm)] border ${url ? 'border-2 border-[var(--accent)]' : 'border-line'}`} data-testid={url ? `previa-foto-extra-${campo}` : undefined} />
          <label htmlFor={id} className="btn btn-ghost flex-1"><IcCamera /> {processando ? 'Processando…' : url ? 'Refazer' : 'Trocar foto'}</label>
        </div>
      ) : (
        <label htmlFor={id} className={`btn btn-soft btn-block !min-h-[72px] border-2 border-dashed ${erro ? '!border-bad' : '!border-line'}`}><IcCamera tamanho={26} /> {processando ? 'Processando…' : 'Tirar foto'}</label>
      )}
      {falhou && <p className="campo-erro">Não foi possível ler a foto. Tire outra.</p>}
    </div>
  );
}

/** Exibição (detalhe/confirmar): só o que tem valor; campos que não existem mais aparecem pelo id. Fotos: miniatura (detalhe) ou "OK" (confirmar). */
export function InfoExtras({ campos, valores, fotos, urlFoto }: { campos: CampoExtra[]; valores: ValoresExtras | undefined | null; fotos?: string[]; urlFoto?: (id: string) => string }) {
  const ents = Object.entries(valores ?? {}).filter(([, v]) => v !== '' && v !== null && v !== undefined);
  const { config } = useApp();
  const porId = new Map(campos.map((c) => [c.id, c]));
  if (!ents.length && !fotos?.length) return null;
  return (
    <>
      {ents.map(([k, v]) => {
        const c = porId.get(k);
        return <Info key={k} rotulo={c?.rotulo ?? k}>{formatarExtra(c, v)}</Info>;
      })}
      {fotos?.map((k) => {
        const c = porId.get(k);
        // fotos de contraprova dos campos do sistema chegam como "sis_<campo>"
        const sis = k.startsWith('sis_') ? config.campos_sistema[k.slice(4) as keyof typeof config.campos_sistema] : undefined;
        const rot = sis ? `${sis.rotulo} (foto)` : c?.tipo === 'foto' ? c.rotulo : `${c?.rotulo ?? k} (foto)`;
        return (
          <Info key={`f-${k}`} rotulo={rot}>
            {urlFoto ? (
              <a href={urlFoto(k)} target="_blank" rel="noreferrer" data-testid={`ver-foto-extra-${k}`}>
                <img src={`${urlFoto(k)}&thumb=1`} alt={rot} className="w-24 h-16 object-cover rounded-[var(--r-sm)] border border-line mt-1" />
              </a>
            ) : 'OK'}
          </Info>
        );
      })}
    </>
  );
}
