import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwind from '@tailwindcss/vite'
import { readFileSync, existsSync, cpSync, mkdirSync, appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { version } from './package.json'

function buildCommit() {
  // Workers Builds may provide a short revision. Resolve it from the checked-out tree.
  const ci = process.env.WORKERS_CI_COMMIT_SHA?.trim()
  let sha = process.env.BETTERFORWARD_COMMIT?.trim() || (/^[a-f0-9]{40}$/i.test(ci || '') ? ci : '')
  if (!sha) {
    try {
      sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      return ''
    }
  }
  if (!/^[a-f0-9]{40}$/i.test(sha)) throw new Error('构建提交号必须为完整的 40 位 Git SHA')
  return sha.toLowerCase()
}

// 仓库和独立部署包使用同一份原版控制台源码。
const source = existsSync('web/index.html') ? 'web' : '../web'
mkdirSync('.console', { recursive: true })
cpSync('package.json', '.console/package.json')
for (const path of ['index.html', 'src']) cpSync(source + '/' + path, '.console/' + path, { recursive: true })
cpSync('ui/legacy.js', '.console/src/legacy.js')
cpSync('ui/snapshot.js', '.console/src/snapshot.js')
appendFileSync(
  '.console/src/main.ts',
  "\nwindow.convertSnapshot = async form => (await import('./legacy.js')).convert(form)\n",
)
export default defineConfig({
  root: '.console',
  publicDir: resolve('public'),
  define: { 'import.meta.env.VITE_CLOUDFLARE': 'true' },
  plugins: [
    vue(),
    tailwind(),
    {
      name: 'build-version',
      generateBundle() {
        // Serve the upstream local credential generator during initial provisioning.
        const source = readFileSync('scripts/credentials.html', 'utf8')
        const script = source.match(/<script>([\s\S]*?)<\/script>/)[1]
        const firstSection = source.slice(0, source.indexOf('</section>') + 10)
        const page = firstSection.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="connect-src \'none\'; form-action \'none\'">')
          .replace('<div id="values" hidden>', '<div id="values" hidden><button id="save" type="button">保存到本机</button><p>下载的 JSON 含明文凭据，请转存到密码管理器后移除本地副本。</p>')
          + '</main><script src="/bootstrap-keys.js"></script></body></html>'
        this.emitFile({type:'asset', fileName:'bootstrap-keys.html', source:page})
        this.emitFile({type:'asset', fileName:'bootstrap-keys.js', source:script + `
          byId('save').addEventListener('click', () => {
            if (!byId('admin').value || !byId('key').value) return
            const record = {site:location.origin,username:'admin',ADMIN_PASSWORD:byId('admin').value,TOKEN_KEY:byId('key').value}
            const link=document.createElement('a')
            link.href=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}))
            link.download='BetterForward-credentials.json'
            link.click()
            setTimeout(()=>URL.revokeObjectURL(link.href),30000)
          })`})
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ version, commit: buildCommit() }),
        })
      },
    },
  ],
  build: { outDir: resolve('dist'), emptyOutDir: true, target: 'es2022' },
})
