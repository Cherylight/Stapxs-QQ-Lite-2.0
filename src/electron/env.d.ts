/// <reference types="vite/client" />

declare const __APP_VERSION__: string

interface ImportMetaEnv {
    readonly VITE_APP_163_MUSIC_API: string
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv
  }
