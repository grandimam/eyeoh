import type { EyeohBridge } from "../shared/ipc"

declare global {
  interface Window {
    // Missing when the UI is open in a plain browser instead of jove's window.
    eyeoh?: EyeohBridge
  }
}

export {}
