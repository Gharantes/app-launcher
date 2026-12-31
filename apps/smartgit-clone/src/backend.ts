// The backend in electron/, through electron/preload.cjs.
declare global {
  interface Window {
    backend: {
      invoke(command: string, args: object): Promise<{ value?: unknown; error?: string }>;
      listen(event: string, run: (payload: never) => void): void;
    };
  }
}

/** Runs a backend command; fails with its error text. */
export async function invoke<T = void>(command: string, args: object): Promise<T> {
  const { value, error } = await window.backend.invoke(command, args);
  if (error !== undefined) throw error;
  return value as T;
}

export const listen = <T>(event: string, run: (payload: T) => void) => window.backend.listen(event, run);
