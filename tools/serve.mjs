// 开发用静态服务器（尽量贴近 Cloudflare Pages / GitHub Pages 的行为）：node tools/serve.mjs [port] [dir]
//  - 目录路径自动找 index.html（/dist/ → /dist/index.html）
//  - 找不到时返回根目录 404.html（状态码 404）
import { createServer } from 'node:http'
import { readFileSync, statSync, existsSync } from 'node:fs'
import { join, resolve, extname, sep } from 'node:path'
const port = Number(process.argv[2] || 8788)
const root = resolve(process.argv[3] || './')
const types = { '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.md': 'text/markdown;charset=utf-8', '.mp4': 'video/mp4' }
const server = createServer((req, res) => {
  try {
    const u = new URL(req.url, 'http://x')
    let p = decodeURIComponent(u.pathname)
    if (p.endsWith('/')) p += 'index.html'
    let f = resolve(join(root, p))
    if (!f.startsWith(root + sep) && f !== root) throw Error('bad path')
    if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html')
    if (!existsSync(f) || !statSync(f).isFile()) {
      const nf = join(root, '404.html')
      if (existsSync(nf)) { res.writeHead(404, { 'Content-Type': types['.html'] }); res.end(readFileSync(nf)); return }
      res.writeHead(404); res.end('404'); return
    }
    const data = readFileSync(f)
    res.writeHead(200, { 'Content-Type': types[extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' })
    res.end(data)
  } catch (e) { res.writeHead(500); res.end('err') }
})
server.listen(port, '127.0.0.1', () => console.log('serving ' + root + ' at http://127.0.0.1:' + port))
