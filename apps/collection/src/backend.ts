// O backend em electron/, pelo electron/preload.cjs.
declare global {
  interface Window {
    backend: {
      invoke(command: string, args: object): Promise<{ value?: unknown; error?: string }>;
      listen(event: string, run: (payload: never) => void): () => void;
    };
  }
}

type Kind = "info" | "warning";
type FileFilter = { name: string; extensions: string[] };

// Roda um comando do backend; falha com o texto do erro.
export const invoke = async <T = void>(command: string, args: object = {}): Promise<T> => {
  const { value, error } = await window.backend.invoke(command, args);
  if (error !== undefined) throw error;
  return value as T;
};

// Devolve a função que para de ouvir.
export const listen = <T>(event: string, run: (payload: T) => void) => window.backend.listen(event, run);

// Devolve o botão clicado; fechar a mensagem vale o último.
export const message = (text: string, options: { title: string; kind?: Kind; buttons?: string[] }) =>
  invoke<string>("message", { text, ...options });

export const ask = async (text: string, options: { title: string; kind?: Kind }) =>
  (await message(text, { ...options, buttons: ["Sim", "Não"] })) === "Sim";

// Diálogos de arquivo: o caminho escolhido, ou null se cancelar.
export const open = (options: { directory?: boolean; title?: string; filters?: FileFilter[] }) => invoke<string | null>("open", options);
export const save = (options: { defaultPath: string; filters: FileFilter[] }) => invoke<string | null>("save", options);

export const readFile = (path: string) => invoke<Uint8Array<ArrayBuffer>>("read_file", { path });
export const readTextFile = async (path: string) => new TextDecoder().decode(await readFile(path));
export const writeTextFile = (path: string, text: string) => invoke("write_text", { path, text });

// Busca pelo backend, que não tem o limite de CORS da página.
export const fetch = async (url: string, { signal }: { signal?: AbortSignal } = {}): Promise<Response> => {
  const aborted = new Promise<never>((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
  const request = invoke<{ status: number; type: string; body: ArrayBuffer }>("fetch", { url });
  const { status, type, body } = await Promise.race([request, aborted]);
  return new Response(body.byteLength ? body : null, { status, headers: { "content-type": type } });
};
