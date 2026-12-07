const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shieldAPI', {
  fetchJson: (url, timeoutMs) => ipcRenderer.invoke('fetch-json', url, timeoutMs),
  saveTextFile: (payload) => ipcRenderer.invoke('save-text-file', payload),
  openDataFolder: () => ipcRenderer.invoke('open-data-folder'),
  archiveStatus: (payload) => ipcRenderer.invoke('archive-status', payload || {}),
  queryHistoricalWindow: (payload) => ipcRenderer.invoke('historical-query', payload),
  ingestHistoricalRange: (payload) => ipcRenderer.invoke('historical-ingest', payload),
  cancelHistoricalDownload: () => ipcRenderer.invoke('historical-cancel'),
  onArchiveProgress: (callback) => {
    const listener = (_event, payload) => {
      if (typeof callback === 'function') callback(payload);
    };
    ipcRenderer.on('archive-progress', listener);
    return () => ipcRenderer.removeListener('archive-progress', listener);
  },
  cloudMlStatus: () => ipcRenderer.invoke('cloudml-status'),
  cloudMlForecast: (payload) => ipcRenderer.invoke('cloudml-forecast', payload),
  providerMlForecast: (payload) => ipcRenderer.invoke('provider-ml-forecast', payload),
  appInfo: () => ipcRenderer.invoke('app-info')
});
