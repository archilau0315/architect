/**
 * 渲染层与主进程之间的唯一通道：白名单方法，不开放 Node。
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kbitDesktop', {
  isDesktop: true,
  pickDirectory: () => ipcRenderer.invoke('desktop:pickDirectory'),
  scanDirectory: (root, max) => ipcRenderer.invoke('desktop:scanDirectory', { root, max }),
  readFile: (filePath) => ipcRenderer.invoke('desktop:readFile', filePath),
  reveal: (filePath) => ipcRenderer.invoke('desktop:reveal', filePath),
  listRoots: () => ipcRenderer.invoke('desktop:roots'),
  forgetRoot: (root) => ipcRenderer.invoke('desktop:forgetRoot', root),
  checkUpdate: () => ipcRenderer.invoke('desktop:checkUpdate'),
  openExternal: (url) => ipcRenderer.invoke('desktop:openExternal', url)
});

ipcRenderer.invoke('desktop:apiBase').then((base) => {
  contextBridge.exposeInMainWorld('__KBIT_API_BASE__', base || 'https://api.kbitai.com.cn');
});
