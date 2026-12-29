// ページからアプリに頼めること：終わる・全画面の切りかえ・つなぎなおす・更新 だけ
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("nuriApp", { quit: () => ipcRenderer.send("quit"), full: () => ipcRenderer.send("full"), retry: () => ipcRenderer.send("retry"),
  update: () => ipcRenderer.send("update"), onUpdate: (f) => ipcRenderer.on("update", (e, m) => f(m)) });
