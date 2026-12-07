import { createRequire } from 'module'
import { defineConfig } from 'electron-vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

import * as viteConfig from './vite.config.ts'

const require = createRequire(import.meta.url)
const { resolveAppVersion } = require('./scripts/app-version.cjs') as {
    resolveAppVersion: (options?: { cwd?: string; env?: Record<string, string | undefined> }) => string
}

export default defineConfig(({ command, mode }) => {
    const appVersion = resolveAppVersion()
    const rendererConfigFn = viteConfig.configFactory('out/renderer', appVersion)
    const rendererConfig = rendererConfigFn({ mode, command })

    return {
        main: {
            define: {
                __APP_VERSION__: JSON.stringify(appVersion),
            },
            plugins: [
                viteStaticCopy({
                    targets: [
                        { src: 'src/electron/assets', dest: './' },
                    ]
                })
            ],
            build: {
                rollupOptions: {
                    input: 'src/electron/index.ts',
                }
            }
        },
        renderer: rendererConfig,
    }
})
