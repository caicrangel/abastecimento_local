/**
 * Fila local (IndexedDB) para rede instável — seção 12.4.
 * O lançamento (dados + foto) fica no aparelho e é reenviado com backoff, sempre com o mesmo client_uuid.
 */
import { api, ApiError, SemConexao } from './api';

export interface ItemFila {
  client_uuid: string;
  /** quem lançou: só essa pessoa vê e reenvia (itens antigos, sem dono, valem para qualquer um) */
  usuario_id?: string;
  veiculo_id: string;
  numero_ordem: string;
  campos: Record<string, string>;
  foto: Blob | null;
  /** fotos dos campos extras (ex.: reservatório de água), por id do campo */
  fotos_extras?: Record<string, Blob>;
  criado_em: number;
  tentativas: number;
  proxima: number;
  status: 'aguardando' | 'nao_aceito';
  erro?: string;
}

const DB = 'cbh-abastecimento';
const STORE = 'fila';
const BACKOFF = [5, 15, 30, 60, 120, 300];

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'client_uuid' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  });
}

async function tx<T>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await abrir();
  return new Promise((ok, falha) => {
    const t = db.transaction(STORE, modo);
    const req = f(t.objectStore(STORE));
    t.oncomplete = () => ok(req ? (req as IDBRequest<T>).result : undefined);
    t.onerror = () => falha(t.error);
  });
}

type Ouvinte = (itens: ItemFila[]) => void;
const ouvintes = new Set<Ouvinte>();
let cache: ItemFila[] = [];

async function notificar() {
  cache = ((await tx<ItemFila[]>('readonly', (s) => s.getAll())) ?? []).sort((a, b) => a.criado_em - b.criado_em);
  ouvintes.forEach((f) => f(cache));
}

export const fila = {
  assinar(f: Ouvinte) {
    ouvintes.add(f);
    f(cache);
    return () => ouvintes.delete(f);
  },
  itens: () => cache,
  async adicionar(item: Omit<ItemFila, 'tentativas' | 'proxima' | 'status' | 'criado_em'>) {
    await tx('readwrite', (s) => s.put({ ...item, criado_em: Date.now(), tentativas: 0, proxima: Date.now() + 5000, status: 'aguardando' } satisfies ItemFila));
    await notificar();
  },
  async remover(id: string) {
    await tx('readwrite', (s) => s.delete(id));
    await notificar();
  },
  async carregar() {
    try {
      await notificar();
    } catch {
      /* navegador sem IndexedDB (modo privado): fila desativada */
    }
  },
};

export async function enviarLancamento(clientUuid: string, campos: Record<string, string>, foto: Blob | null, fotosExtras: Record<string, Blob> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  if (foto) fd.append('foto', foto, 'odometro.jpg');
  for (const [id, b] of Object.entries(fotosExtras)) fd.append(`foto_extra_${id}`, b, `${id}.jpg`);
  return api<Record<string, unknown>>('/api/abastecimentos', { method: 'POST', body: fd, headers: { 'Idempotency-Key': clientUuid } });
}

let processando = false;
export const doUsuario = (i: ItemFila, usuarioId: string | undefined) => !i.usuario_id || i.usuario_id === usuarioId;

export async function processarFila(usuarioId: string, forcar = false, aoEnviar?: (i: ItemFila) => void) {
  if (processando) return;
  processando = true;
  try {
    for (const item of [...cache]) {
      if (item.status !== 'aguardando' || !doUsuario(item, usuarioId)) continue;
      if (!forcar && item.proxima > Date.now()) continue;
      try {
        await enviarLancamento(item.client_uuid, item.campos, item.foto, item.fotos_extras);
        await fila.remover(item.client_uuid);
        aoEnviar?.(item);
      } catch (e) {
        const t = item.tentativas + 1;
        let novo: ItemFila;
        if (e instanceof SemConexao || (e instanceof ApiError && e.status >= 500)) {
          novo = { ...item, tentativas: t, proxima: Date.now() + BACKOFF[Math.min(t, BACKOFF.length - 1)] * 1000, erro: e.message };
        } else if (e instanceof ApiError && e.codigo === 'NAO_AUTENTICADO') {
          novo = { ...item, tentativas: t, proxima: Date.now() + 60_000, erro: 'Entre novamente para enviar.' };
        } else {
          // 409 (outro abastecedor lançou), validação etc.: não adianta reenviar
          novo = { ...item, tentativas: t, status: 'nao_aceito', erro: e instanceof Error ? e.message : 'Não aceito' };
        }
        await tx('readwrite', (s) => s.put(novo));
        await notificar();
        if (e instanceof SemConexao) break;
      }
    }
  } finally {
    processando = false;
  }
}
