import { contextBridge, ipcRenderer } from 'electron'
import type { Commands, Events } from '../main/index.ts'

const api = {
  call: <K extends keyof Commands>(name: K, ...args: Parameters<Commands[K]>): Promise<Awaited<ReturnType<Commands[K]>>> =>
    ipcRenderer.invoke('call', name, args),
  on: <K extends keyof Events>(name: K, run: (value: Events[K]) => void) => {
    const listener = (_: unknown, value: Events[K]) => run(value)
    ipcRenderer.on(name, listener)
    return () => void ipcRenderer.off(name, listener)
  }
}

export type Api = typeof api
contextBridge.exposeInMainWorld('api', api)
