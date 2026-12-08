export class ApiError extends Error {
  constructor(
    public status: number,
    public codigo: string,
    mensagem: string,
    public dados: Record<string, unknown> = {},
  ) {
    super(mensagem);
  }
  get campos(): Record<string, string> {
    return (this.dados.campos as Record<string, string>) ?? {};
  }
}

/** Falha de rede (servidor inalcançável / Wi-Fi caiu). */
export class SemConexao extends Error {
  constructor() {
    super('Sem conexão com o servidor');
  }
}

type Ouvinte = (e: ApiError) => void;
const ouvintes = new Set<Ouvinte>();
export const aoErroGlobal = (f: Ouvinte) => {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
};

export async function api<T = unknown>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(init.json);
  }
  let r: Response;
  try {
    r = await fetch(url, { ...init, headers, body, credentials: 'same-origin' });
  } catch {
    throw new SemConexao();
  }
  if (r.status === 204) return undefined as T;
  const tipo = r.headers.get('content-type') ?? '';
  const dados = tipo.includes('application/json') ? await r.json().catch(() => ({})) : await r.text();
  if (!r.ok) {
    const d = (typeof dados === 'object' ? dados : {}) as Record<string, unknown>;
    const e = new ApiError(r.status, String(d.erro ?? 'ERRO'), String(d.mensagem ?? `Erro ${r.status}`), d);
    if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'TROCAR_SENHA') ouvintes.forEach((f) => f(e));
    throw e;
  }
  return dados as T;
}

export const mensagemErro = (e: unknown) =>
  e instanceof ApiError || e instanceof SemConexao ? e.message : e instanceof Error ? e.message : 'Erro inesperado';
