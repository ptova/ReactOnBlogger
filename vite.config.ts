import {defineConfig, type Plugin} from 'vite'
import react from '@vitejs/plugin-react'
import {writeFileSync, readdirSync} from 'node:fs'
import {join} from 'node:path'

/**
 * After the bundle is written, emit dist/version.json with the hashed entry
 * filenames. git-deploy.sh fills in the real commit SHA before pushing.
 */
function versionJsonPlugin(): Plugin {
    return {
        name: 'version-json',
        closeBundle() {
            const outDir = join(process.cwd(), 'dist')
            const files = readdirSync(outDir)
            const js = files.find((f) => /^index\.[^.]+\.js$/.test(f))
            const css = files.find((f) => /^index\.[^.]+\.css$/.test(f))
            if (!js || !css) {
                throw new Error(
                    `version-json: expected index.<hash>.js and index.<hash>.css in dist/ (found: ${files.join(', ')})`,
                )
            }
            writeFileSync(
                join(outDir, 'version.json'),
                JSON.stringify({commit: 'PLACEHOLDER', js, css}, null, 2) + '\n',
            )
        },
    }
}

// Relative base so commit-pinned CDN loads resolve chunks/assets under @<sha>/dist/.
const baseUrl = process.env.NODE_ENV === 'production' ? './' : '/'

export default defineConfig({
    plugins: [react(), versionJsonPlugin()],
    base:    baseUrl,
    build:   {
        rollupOptions:     {
            output: {
                entryFileNames: 'index.[hash].js',
                chunkFileNames: '[name].[hash].js',
                assetFileNames: (assetInfo) => {
                    const isCss = assetInfo.names?.some(name => name.endsWith('.css'))
                    if (isCss) {
                        return 'index.[hash].css'
                    }
                    return 'assets/[name].[hash][extname]'
                }
            }
        },
        assetsInlineLimit: 100000000,
        copyPublicDir:     false
    }
})
