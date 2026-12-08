// What the page can ask the desktop app for: save a file through a normal Save dialog,
// or save a CueRunner show folder (its audio, then its show file inside that folder).
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("pitDesktop", {
  saveFile: (name, data) => ipcRenderer.invoke("save-file", name, data),
  saveFolder: (name, files) => ipcRenderer.invoke("save-folder", name, files),
  writeFile: (file, data) => ipcRenderer.invoke("write-file", file, data),
  platform: process.platform
});
