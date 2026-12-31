// O único caminho da página até o backend.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("backend", {
  invoke: (command, args) => ipcRenderer.invoke("invoke", command, args),
  listen: (event, run) => {
    const onEvent = (_, name, payload) => name === event && run(payload);
    ipcRenderer.on("event", onEvent);
    return () => ipcRenderer.off("event", onEvent);
  },
});
