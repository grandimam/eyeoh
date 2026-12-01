// The preload gives the UI window.eyeoh, its only way to the rest of the app.
// It runs sandboxed, so it can't load other files: the channel names below
// repeat IPC in shared/ipc.ts (a test checks they match), and types are
// imported for checking only.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron"
import type { EyeohBridge, ImportedVideo, ImportProgressEvent, OpenedVideo, ProbeResult } from "../shared/ipc"

function arg(name: string): string | undefined {
  const prefix = `--${name}=`
  return process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length)
}

const origin = arg("eyeoh-origin")

// Only eyeoh's own pages get the bridge. The main process checks the sender
// again on every call.
if (origin && `${window.location.protocol}//${window.location.host}` === origin) {
  const bridge: EyeohBridge = {
    version: arg("eyeoh-version") ?? "",
    platform: process.platform,
    openVideo: (): Promise<OpenedVideo | null> => ipcRenderer.invoke("eyeoh:video:open"),
    probe: (file: string): Promise<ProbeResult> => ipcRenderer.invoke("eyeoh:video:probe", String(file)),
    takeOpened: (): Promise<OpenedVideo[]> => ipcRenderer.invoke("eyeoh:video:take-opened"),
    importVideo: (file: string): Promise<ImportedVideo> => ipcRenderer.invoke("eyeoh:video:import", String(file)),
    onImportProgress: (listener: (e: ImportProgressEvent) => void) => {
      const handler = (_e: IpcRendererEvent, ev: ImportProgressEvent) => listener(ev)
      ipcRenderer.on("eyeoh:import:progress", handler)
      return () => {
        ipcRenderer.removeListener("eyeoh:import:progress", handler)
      }
    },
    onVideoOpened: (listener: (video: OpenedVideo) => void) => {
      const handler = (_e: IpcRendererEvent, video: OpenedVideo) => listener(video)
      ipcRenderer.on("eyeoh:video:opened", handler)
      return () => {
        ipcRenderer.removeListener("eyeoh:video:opened", handler)
      }
    },
  }
  contextBridge.exposeInMainWorld("eyeoh", bridge)
}
