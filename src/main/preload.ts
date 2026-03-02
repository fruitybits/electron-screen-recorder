import { contextBridge, ipcRenderer } from 'electron';

export type ScreenPermissionStatus =
  | 'granted'
  | 'denied'
  | 'restricted'
  | 'not-determined'
  | 'unknown';

const electronHandler = {
  capture: {
    async getSources(): Promise<{ id: string; name: string }[]> {
      return ipcRenderer.invoke('getSources');
    },
    async getOperatingSystem(): Promise<string> {
      return ipcRenderer.invoke('getOperatingSystem');
    },
    async setSource(sourceId: string | null): Promise<void> {
      await ipcRenderer.invoke('capture:setSource', sourceId);
    },
    async saveVideo(videoBuffer: ArrayBuffer): Promise<string | null> {
      return ipcRenderer.invoke('video:save', videoBuffer);
    },
    async getScreenPermissionStatus(): Promise<ScreenPermissionStatus> {
      return ipcRenderer.invoke('permissions:screenStatus');
    },
    async openScreenRecordingSettings(): Promise<void> {
      await ipcRenderer.invoke('permissions:openScreenRecordingSettings');
    },
  },
};

contextBridge.exposeInMainWorld('electron', electronHandler);

export type ElectronHandler = typeof electronHandler;
