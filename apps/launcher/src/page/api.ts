type Reply = { value: unknown } | { error: string };

declare global {
  interface Window {
    // See preload.cjs.
    backend: {
      invoke(command: string, args?: object): Promise<Reply>;
      onProgress(listener: (id: string, value: number) => void): void;
    };
  }
}

export type AppInfo = {
  id: string;
  name: string;
  about: string;
  /** This launcher. */
  self: boolean;
  /** This launcher runs from source, so it has nothing to update. */
  fixed: boolean;
  installed: { version: string | null; path: string } | null;
};

/** Calls a command of backend.js; rejects with its error. */
export async function invoke<T = void>(command: string, args?: object): Promise<T> {
  const reply = await window.backend.invoke(command, args);
  if ("error" in reply) throw new Error(reply.error);
  return reply.value as T;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export type Message = { text: string; error?: boolean };
