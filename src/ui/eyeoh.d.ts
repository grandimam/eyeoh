import type { EyeohBridge } from "../shared/ipc"

declare global {
  interface Window {
    // Missing when the UI is open in a plain browser instead of io's window.
    eyeoh?: EyeohBridge
  }
}

export {}
