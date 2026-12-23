# 奶龙酷跑 · 部署手册

本项目是**零依赖的纯静态站点**：没有打包步骤、没有服务端、没有环境变量。仓库根目录本身就是可运行的站点，`npm run build` 只是把运行必需的文件拷贝到一个干净的 `dist/` 目录，方便整目录上传到任意静态托管。

---

## 1. 部署产物 `dist/`

```bash
npm run build          # 即 node tools/build-dist.mjs
```

产物约 6.5 MB、45 个文件：

| 内容 | 说明 |
| --- | --- |
| `index.html` | 入口（内联样式、内联 SVG favicon） |
| `404.html` | 404 页面（相对路径返回首页） |
| `robots.txt` | 允许抓取 |
| `js/*.js` | `content.js` `rules.js` `audio.js` `gfx.js` `main.js`，相对路径引用 |
| `assets/img/*.webp`、`assets/audio/*.mp3`、`assets/*.json` | 图片、音频与素材清单 |
| `_headers` | 来自 `deploy/cloudflare/_headers`，**仅 Cloudflare Pages 生效**，用于设置缓存与安全响应头；其它托管会忽略它 |

构建脚本自带自检，任一项失败会直接退出（非 0）：

- 入口必需文件 / 脚本 / 资源齐全；
- `index.html` 与各 `js` 里引用的 `assets/...` 路径在产物中真实存在；
- 没有任何以 `/` 开头的绝对路径资源引用（保证子路径部署可用）；
- 产物中混入 `qa/`、`tests/`、`tools/`、`docs/`、`.git`、`node_modules` 等开发文件时直接报错。

本地预览产物：

```bash
node tools/serve.mjs 8800 dist
# 打开 http://127.0.0.1:8800/
```

> `dist/` 已加入 `.gitignore`，不会提交到仓库，每次构建都会整目录重建。

---

## 2. Cloudflare Pages

### 方式 A：Git 集成（推荐，push 自动发布）

Cloudflare 控制台 → **Workers & Pages → Create → Pages → Connect to Git** → 选择 `nailongkupao` 仓库，然后填写：

| 配置项 | 填写 |
| --- | --- |
| Project name | `nailong-kupao`（或任意） |
| Production branch | `main` |
| Framework preset | `None` |
| Build command | `npm run build`（等价于 `node tools/build-dist.mjs`） |
| Build output directory | `dist` |
| Root directory | 留空 |

`package.json` 里没有任何依赖，`npm install` 只是一个空操作；构建脚本只用 Node 内置模块（Node 18+ 即可）。

### 方式 B：命令行直传（Wrangler）

```bash
npm run build
npx wrangler login
npx wrangler pages deploy dist --project-name=nailong-kupao
# 或者：在项目根目录直接 npx wrangler pages deploy（读取 wrangler.toml 里的 pages_build_output_dir = "./dist"）
```

仓库根目录的 `wrangler.toml`：

```toml
name = "nailong-kupao"
compatibility_date = "2026-12-23"
pages_build_output_dir = "./dist"
```

### 方式 C：控制台拖拽

`npm run build` 后，把整个 `dist/` 文件夹拖进 Cloudflare Pages 的 **Direct Upload** 区域即可。

### 缓存与响应头（`deploy/cloudflare/_headers`）

| 路径 | Cache-Control |
| --- | --- |
| `/index.html`、`/404.html` | `max-age=0, must-revalidate`（发版立即生效） |
| `/js/*` | `max-age=3600`（1 小时） |
| `/assets/img/*`、`/assets/audio/*` | `max-age=604800`（7 天） |
| 全站 | `X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin` |

图片和音频文件名固定且不带内容哈希：**换素材时直接覆盖同名文件**即可，最长 7 天后全量生效（急用可强刷或改文件名）。故意没有加 `immutable`，避免更新后访客长期看到旧画面。

### 自定义域名 / 国内访问

- Pages 项目 → Custom domains 可绑定自己的域名，自动签发 HTTPS 证书。
- Cloudflare 免费版 Pages 不限流量与请求数，但国内访问速度/稳定性取决于网络环境，如面向国内正式运营建议使用自有域名并做备案与加速评估。

---

## 3. GitHub Pages（GitHub Actions，同样只发布 dist）

发布方式已改为与 Cloudflare 同源：`.github/workflows/pages.yml` 在每次 push 到 `main`（或手动 `workflow_dispatch`）时执行：

1. `actions/checkout@v4` 拉取仓库
2. `actions/setup-node@v4`（Node 20）
3. `npm run build` → 生成 `dist/`（脚本自带自检：引用完整、无绝对路径、无开发文件）
4. `actions/configure-pages@v5` + `actions/upload-pages-artifact@v3` 上传 `dist/`
5. `actions/deploy-pages@v4` 发布到 `github-pages` 环境

### 需要做一次的设置

仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。

> 如果 Source 还停留在「Deploy from a branch」，部署步骤会失败并提示 Pages 未配置为 Actions 来源。切换后到 Actions 页面重新运行一次 workflow（或再 push 一次）即可。
>
> 切换之前旧方式也能用：根目录仍是完整站点（`index.html`、`js/`、`assets/`、`.nojekyll` 都保留），Branch → `main` / `/ (root)` 照样出游戏，不会青黄不接。

### 发布结果

- 站点地址：`https://yao3149213283.github.io/nailongkupao/`（项目子路径；全部相对路径，已按 `/dist/` 子路径实测可玩、无 404）
- 站点内容 = `dist/` 白名单：`index.html`、`404.html`、`robots.txt`、`js/`、`assets/`；不再包含 `tools/`、`tests/`、`qa/`、`docs/`、`.tools/`、`README.md`、`deploy/` 等开发内容
- `dist/404.html` 会被自动识别为 404 页面
- `dist/_headers` 在 GitHub Pages 上只是普通文件，不生效（GitHub Pages 不支持自定义响应头，缓存遵循其 CDN 默认策略）
- `.nojekyll` 只对旧 branch 模式有意义；Actions 发布直接上传 artifact，不经过 Jekyll
- `dist/` 在 `.gitignore` 中，不入库，每次由 Action 现场构建
- 自定义域名：Settings → Pages → Custom domain 填好后，在域名服务商添加 CNAME 指向 `yao3149213283.github.io`（项目子路径会变成域名根）

---

## 4. 其它静态托管

Vercel / Netlify / 对象存储 / Nginx 等同样可用：

- 构建命令 `npm run build`，输出目录 `dist`；或直接使用仓库根目录（不构建也可以）。
- 所有资源为相对路径，既可部署在域名根，也可放在任意子目录（如 `https://example.com/games/nailong/`）。

---

## 5. 常见问题

**Q：打开页面后没有声音？**
浏览器禁止自动播放，需要先点击一次画面或按任意键（首页点任意处即可解锁）。音乐与音效设置会保存在浏览器本地（`localStorage`）。

**Q：`file://` 双击打开和线上有什么不同？**
游戏逻辑完全一致。差别只在音频：`file://` 下 BGM 由 `<audio>` 元素直接播放（音量 0.3 左右），`http(s)` 下 BGM 接入 Web Audio 总线（支持暂停低通、大笑压低等效果）。另外 `file://` 下没有 `_headers` 缓存策略。

**Q：更新了图片 / 音频，Cloudflare 上多久生效？**
同名替换最长 7 天（受缓存头影响）；改文件名或强刷立即生效。`index.html` 与 `js/*` 分别是最快生效与 1 小时。

**Q：为什么 `dist/` 不提交到仓库？**
产物可由 `npm run build` 随时重建，避免二进制/重复文件污染历史；Cloudflare Git 集成与上面的 Actions 方案都会在发布时现场构建。

**Q：存档会在不同域名之间同步吗？**
不会。排行榜、最佳纪录、每日任务、音量设置都存在浏览器的 `localStorage` 里，按域名隔离；换域名相当于新存档。
