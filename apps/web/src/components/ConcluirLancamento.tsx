import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { chaveFotoSistema, formatLitros, parseDecimalBR, parseInteiro, validarVolumes, type CampoSistemaId } from '@cbh/shared';
import { api, ApiError, mensagemErro } from '../lib/api';
import { useApp } from '../lib/contexto';
import { comprimirFoto } from '../lib/foto';
import type { ItemQuadro } from '../lib/tipos';
import { FotoExtra, type FotosForm } from './CamposExtras';
import { Campo, CampoRoleta, camposLeitura, leituraValida, leituraVazia, type EstadoLeitura } from './Campos';
import { IcCamera, IcCheck } from './Icones';
import { useToast } from './Toast';

/**
 * Completa um lançamento laranja: só os campos obrigatórios que ficaram em branco
 * (ex.: diesel e ARLA anotados no fim do abastecimento). Qualquer abastecedor do plantão pode concluir.
 */
export function ConcluirLancamento({ item, aoVoltar, aoConcluir }: { item: ItemQuadro; aoVoltar: () => void; aoConcluir: () => void }) {
  const { config } = useApp();
  const cs = config.campos_sistema;
  const toast = useToast();
  const qc = useQueryClient();
  const faltam = new Set((item.a_concluir ?? []) as CampoSistemaId[]);
  const [diesel, setDiesel] = useState('');
  const [arla, setArla] = useState('');
  const [km, setKm] = useState('');
  const [leitura, setLeitura] = useState<EstadoLeitura>(leituraVazia());
  const [foto, setFoto] = useState<Blob | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const inputFoto = useRef<HTMLInputElement>(null);
  const [fotosSis, setFotosSis] = useState<FotosForm>({});
  // valor preenchido agora em cada campo que pede foto de contraprova ("Exigir foto")
  const preenchido: Partial<Record<CampoSistemaId, boolean>> = {
    roleta: !leitura.naoLida && parseInteiro(leitura.valor) !== null,
    arla: !!arla.trim() && parseDecimalBR(arla) !== null,
    diesel: !!diesel.trim() && parseDecimalBR(diesel) !== null,
    km: parseInteiro(km) !== null,
  };
  const pedeFoto = (id: CampoSistemaId) => id !== 'foto' && faltam.has(id) && !!cs[id].exigir_foto && !!preenchido[id];
  const fotoSis = (id: CampoSistemaId) => {
    if (!pedeFoto(id)) return null;
    const k = chaveFotoSistema(id);
    const erro = erros[`foto_${id}`];
    return (
      <div data-testid={`concluir-foto-sis-${id}`}>
        <FotoExtra id={`concluir-${k}`} campo={k} rotulo={`Foto para comprovar: ${cs[id].rotulo}`} blob={fotosSis[k] ?? null} atual={null} erro={!!erro}
          set={(b) => { setFotosSis((f) => { const n = { ...f }; if (b) n[k] = b; else delete n[k]; return n; }); setErros((x) => ({ ...x, [`foto_${id}`]: '' })); }} />
        {erro && <p className="campo-erro" role="alert">{erro}</p>}
      </div>
    );
  };

  const vol = validarVolumes({
    diesel: faltam.has('diesel') ? parseDecimalBR(diesel) : null,
    usaDiesel: faltam.has('diesel'),
    arla: faltam.has('arla') ? parseDecimalBR(arla) : null,
    usaArla: faltam.has('arla'),
    tanqueDiesel: item.tanque_diesel_l ?? 0,
    tanqueArla: item.tanque_arla_l ?? null,
    dieselAltoPct: config.diesel_alto_pct,
  });

  const aoFoto = async (f: File | undefined) => {
    if (!f) return;
    try {
      const b = await comprimirFoto(f, config.foto_lado_max_px, config.foto_qualidade);
      if (fotoUrl) URL.revokeObjectURL(fotoUrl);
      setFoto(b);
      setFotoUrl(URL.createObjectURL(b));
      setErros((e) => ({ ...e, foto: '' }));
    } catch {
      setErros((e) => ({ ...e, foto: 'Não foi possível ler a foto. Tire outra.' }));
    } finally {
      if (inputFoto.current) inputFoto.current.value = '';
    }
  };

  const enviar = async () => {
    const e: Record<string, string> = { ...vol.erros };
    if (faltam.has('roleta') && !leituraValida(leitura, item.ultima_roleta, config.roleta_salto_max)) {
      e.roleta = leitura.naoLida ? 'Escolha o motivo de não ter lido.' : 'Anote a roleta (ou confirme a leitura).';
    }
    if (faltam.has('km') && parseInteiro(km) === null) e.km = `Informe ${cs.km.rotulo}.`;
    if (faltam.has('foto') && !foto) e.foto = `Tire a ${cs.foto.rotulo.toLowerCase()}.`;
    for (const id of ['roleta', 'arla', 'diesel', 'km'] as const) {
      if (pedeFoto(id) && !fotosSis[chaveFotoSistema(id)]) e[`foto_${id}`] = `${cs[id].rotulo}: tire a foto para comprovar.`;
    }
    setErros(e);
    setErroGeral(null);
    if (Object.values(e).some(Boolean)) return;
    const fd = new FormData();
    if (faltam.has('diesel')) fd.append('diesel_l', diesel);
    if (faltam.has('arla')) fd.append('arla_l', arla);
    if (faltam.has('km')) fd.append('odometro_km', km);
    if (faltam.has('roleta')) {
      const l = camposLeitura(leitura);
      if (l.roleta !== undefined) fd.append('roleta', String(l.roleta));
      if (l.roleta_nao_lida_motivo) fd.append('roleta_nao_lida_motivo', l.roleta_nao_lida_motivo);
      if (l.confirma_leitura) fd.append('confirma_leitura', 'true');
    }
    if (faltam.has('foto') && foto) fd.append('foto', foto, 'odometro.jpg');
    for (const id of ['roleta', 'arla', 'diesel', 'km'] as const) {
      const k = chaveFotoSistema(id);
      if (pedeFoto(id) && fotosSis[k]) fd.append(`foto_extra_${k}`, fotosSis[k], `${k}.jpg`);
    }
    setEnviando(true);
    try {
      const r = await api<{ avisos?: string[] }>(`/api/abastecimentos/${item.abastecimento_id}/concluir`, { method: 'POST', body: fd });
      toast(`${item.numero_ordem} concluído${r.avisos?.length ? ` · ${r.avisos.join(' ')}` : ''}`, 'sucesso');
      await qc.invalidateQueries();
      aoConcluir();
    } catch (err) {
      if (err instanceof ApiError && err.codigo === 'VALIDACAO' && err.campos) setErros(err.campos);
      else if (err instanceof ApiError && (err.codigo === 'ROLETA_CONFIRMAR' || err.codigo === 'ROLETA_OBRIGATORIA')) setErros({ roleta: err.message });
      else if (err instanceof ApiError && err.codigo === 'CONFLITO') {
        toast(err.message, 'info');
        qc.invalidateQueries();
        aoConcluir();
        return;
      }
      setErroGeral(mensagemErro(err));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={(ev) => { ev.preventDefault(); void enviar(); }} data-testid="form-concluir">
      <h3 className="text-lg font-bold -mt-1">Concluir lançamento</h3>
      <p className="text-sm text-muted -mt-2">Preencha só o que ficou em branco. O resto do lançamento já está salvo.</p>
      {faltam.has('roleta') && (
        <CampoRoleta id="roleta-concluir" l={leitura} set={(l) => { setLeitura(l); setErros((x) => ({ ...x, roleta: '' })); }} anterior={item.ultima_roleta} anteriorData={item.ultima_roleta_data} erro={erros.roleta} />
      )}
      {fotoSis('roleta')}
      {faltam.has('foto') && (
        <div>
          <span className="campo-label">{cs.foto.rotulo}</span>
          <input ref={inputFoto} type="file" accept="image/*" capture="environment" className="sr-only" id="foto-concluir" onChange={(ev) => aoFoto(ev.target.files?.[0])} data-testid="concluir-foto" />
          {fotoUrl ? (
            <div className="flex items-center gap-3">
              <img src={fotoUrl} alt={`Prévia: ${cs.foto.rotulo}`} className="w-28 h-20 object-cover rounded-[var(--r-sm)] border border-line" />
              <label htmlFor="foto-concluir" className="btn btn-ghost flex-1"><IcCamera /> Refazer</label>
            </div>
          ) : (
            <label htmlFor="foto-concluir" className={`btn btn-soft btn-block !min-h-[72px] border-2 border-dashed ${erros.foto ? '!border-bad' : '!border-line'}`}><IcCamera tamanho={26} /> Tirar foto</label>
          )}
          {erros.foto && <p className="campo-erro">{erros.foto}</p>}
        </div>
      )}
      {faltam.has('arla') && (
        <Campo rotulo={cs.arla.rotulo} htmlFor="arla-concluir" erro={erros.arla} dica={item.tanque_arla_l ? `Tanque de ARLA: ${formatLitros(item.tanque_arla_l)} L` : undefined}>
          <input id="arla-concluir" className="input input-grande" inputMode="decimal" autoComplete="off" placeholder={cs.arla.exemplo || undefined} value={arla} onChange={(ev) => setArla(ev.target.value)} aria-invalid={!!erros.arla} data-testid="concluir-arla" />
        </Campo>
      )}
      {fotoSis('arla')}
      {faltam.has('diesel') && (
        <Campo rotulo={cs.diesel.rotulo} htmlFor="diesel-concluir" erro={erros.diesel} dica={item.tanque_diesel_l ? `Capacidade do tanque: ${formatLitros(item.tanque_diesel_l)} L` : undefined}>
          <input id="diesel-concluir" className="input input-grande" inputMode="decimal" autoComplete="off" placeholder={cs.diesel.exemplo || undefined} value={diesel} onChange={(ev) => setDiesel(ev.target.value)} aria-invalid={!!erros.diesel} data-testid="concluir-diesel" />
        </Campo>
      )}
      {fotoSis('diesel')}
      {faltam.has('km') && (
        <Campo rotulo={cs.km.rotulo} htmlFor="km-concluir" erro={erros.km}>
          <input id="km-concluir" className="input input-grande" inputMode="numeric" autoComplete="off" placeholder={cs.km.exemplo || undefined} value={km} onChange={(ev) => setKm(ev.target.value.replace(/\D/g, ''))} aria-invalid={!!erros.km} data-testid="concluir-km" />
        </Campo>
      )}
      {fotoSis('km')}
      {vol.avisos.length > 0 && !vol.erros.diesel && <p className="pill pill-warn !rounded-[var(--r-sm)] !py-2">{vol.avisos.join(' ')}</p>}
      {erroGeral && <p className="campo-erro" role="alert">{erroGeral}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" onClick={aoVoltar}>Voltar</button>
        <button type="submit" className="btn btn-primary btn-lg flex-1" disabled={enviando} data-testid="confirmar-concluir"><IcCheck /> {enviando ? 'Salvando…' : 'Concluir lançamento'}</button>
      </div>
    </form>
  );
}
