// The page's only way to the backend.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("backend", {
  invoke: (command, args) => ipcRenderer.invoke("invoke", command, args),
  listen: (event, run) => ipcRenderer.on("event", (_, name, payload) => name === event && run(payload)),
});
