// 生成部署产物 dist/：只包含运行所需文件，可直接发布到 Cloudflare Pages / 任意静态托管 / GitHub Pages
// 用法：node tools/build-dist.mjs   （或 npm run build）
// 说明：源文件仍留在仓库根目录（index.html、js/、assets/），本脚本不修改仓库任何源文件。
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')

// ── 运行时站点文件（白名单）──
const SITE_FILES = ['index.html', '404.html', 'robots.txt']
const SITE_DIRS = ['js', 'assets']
// Cloudflare Pages 专用响应头（放在 deploy/cloudflare 下，部署时复制到产物根；其它托管会把它当普通文件忽略）
const CF_FILES = ['_headers']

const problems = []
const fail = (msg) => problems.push(msg)

function rmrf(p) {
  if (!resolve(p).startsWith(ROOT + sep)) throw new Error('拒绝清理项目目录之外的路径: ' + p)
  rmSync(p, { recursive: true, force: true })
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

// 逐文件递归复制（不用 fs.cpSync：部分 Node 22 Windows 构建对目录递归复制会异常退出）
function copyAny(src, dst) {
  if (statSync(src).isDirectory()) {
    mkdirSync(dst, { recursive: true })
    for (const name of readdirSync(src)) copyAny(join(src, name), join(dst, name))
  } else {
    mkdirSync(dirname(dst), { recursive: true })
    copyFileSync(src, dst)
  }
}

// ── 1. 清空并重建 dist ──
rmrf(DIST)
mkdirSync(DIST, { recursive: true })

for (const f of SITE_FILES) {
  const src = join(ROOT, f)
  if (!existsSync(src)) { fail(`缺少必需文件: ${f}`); continue }
  copyAny(src, join(DIST, f))
}
for (const d of SITE_DIRS) {
  const src = join(ROOT, d)
  if (!existsSync(src)) { fail(`缺少必需目录: ${d}/`); continue }
  copyAny(src, join(DIST, d))
}
for (const f of CF_FILES) {
  const src = join(ROOT, 'deploy', 'cloudflare', f)
  if (!existsSync(src)) { fail(`缺少 Cloudflare 配置文件: deploy/cloudflare/${f}`); continue }
  copyAny(src, join(DIST, f))
}

// ── 2. 自检：不混入开发文件 ──
const FORBIDDEN = ['qa', 'tests', 'tools', 'docs', 'deploy', '.git', '.tools', '.workbuddy', 'node_modules', 'wrangler.toml', 'package.json']
for (const name of FORBIDDEN) {
  if (existsSync(join(DIST, name))) fail(`dist/ 中不应出现开发文件: ${name}`)
}

// ── 3. 自检：入口引用的脚本 / 样式都存在于 dist ──
const html = existsSync(join(DIST, 'index.html')) ? readFileSync(join(DIST, 'index.html'), 'utf8') : ''
for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const ref = m[1]
  if (/^(data:|https?:|mailto:|#)/.test(ref)) continue
  if (ref.startsWith('/')) { fail(`index.html 使用了绝对路径引用（部署到子路径会 404）: ${ref}`); continue }
  const clean = ref.split(/[?#]/)[0]
  if (!existsSync(join(DIST, clean))) fail(`index.html 引用的文件不存在: ${ref}`)
}

// ── 4. 自检：JS 里写死的素材 / 配置路径都能在 dist 中找到，且没有绝对路径 ──
const jsDir = join(DIST, 'js')
const jsFiles = existsSync(jsDir) ? readdirSync(jsDir).filter((f) => f.endsWith('.js')) : []
let refCount = 0
for (const f of jsFiles) {
  const code = readFileSync(join(jsDir, f), 'utf8')
  for (const m of code.matchAll(/['"](assets\/[A-Za-z0-9_\-./]+)['"]/g)) {
    refCount++
    if (!existsSync(join(DIST, m[1]))) fail(`js/${f} 引用的资源不存在: ${m[1]}`)
  }
  for (const m of code.matchAll(/['"]\/(?:assets|js)\/[A-Za-z0-9_\-./]+['"]/g)) {
    fail(`js/${f} 出现绝对路径资源引用（子路径部署会 404）: ${m[0]}`)
  }
}
for (const need of ['js/content.js', 'js/rules.js', 'js/audio.js', 'js/gfx.js', 'js/main.js']) {
  if (!existsSync(join(DIST, need))) fail(`缺少运行时脚本: ${need}`)
}

if (problems.length) {
  console.error('构建失败：')
  for (const p of problems) console.error('  ✗ ' + p)
  process.exit(1)
}

// ── 5. 输出产物清单 ──
const files = walk(DIST).sort()
let total = 0
const lines = []
for (const f of files) {
  const size = statSync(f).size
  total += size
  lines.push(`  ${relative(DIST, f).split(sep).join('/').padEnd(42)} ${(size / 1024).toFixed(1).padStart(8)} KB`)
}
console.log(`部署产物已生成：dist/  （${files.length} 个文件，共 ${(total / 1024 / 1024).toFixed(2)} MB）`)
console.log(lines.join('\n'))
console.log(`自检通过：入口脚本齐全、${refCount} 处资源引用均存在、无绝对路径、无开发文件混入`)
console.log('下一步：')
console.log('  · Cloudflare Pages（Git 集成）：构建命令 npm run build   输出目录 dist')
console.log('  · Cloudflare Pages（命令行直传）：npx wrangler pages deploy dist --project-name=nailong-kupao')
console.log('  · 本地预览：node tools/serve.mjs 8800 dist')
