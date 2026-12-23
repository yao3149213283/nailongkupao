# 奶龙酷跑

纯静态 HTML5 Canvas 横屏跑酷小游戏（类似《天天酷跑》）：无构建依赖、无后端、无第三方库，**离线可玩**，可一键部署到 Cloudflare Pages / GitHub Pages 等任意静态托管。

## 快速开始

- **直接玩**：双击 `index.html`（`file://` 下全部功能可用）。
- **本地服务器**（推荐，与线上环境一致）：

```bash
node tools/serve.mjs 8799 .     # 或 npm run serve
# 打开 http://127.0.0.1:8799/
```

> 浏览器要求先点击 / 按任意键一次才会出声（自动播放策略）；手机请横屏握持。

## 操作

| 动作 | 电脑 | 手机 |
| --- | --- | --- |
| 跳跃 / 二段跳 | 空格、↑、W、鼠标左键点击画面 | 点画面 / 右下跳跃键 |
| 滑铲（按住持续，松开立即起身） | 按住 ↓ 或 S、按住鼠标右键 | 按住左下按钮 / 向下滑动并按住 |
| 空中下砸 | 空中按住滑铲键，落地接滑铲 | 同左 |
| 暂停 | P / Esc | 右上角暂停按钮 |

- 小怪可以**从上方踩扁并弹起**（+15 分、回能量、送一次二段跳）；正面撞上小怪或木箱直接出局。
- 落闸不秒死：被顶住会一直后退，按住滑铲即可脱身，被顶出画面才结束，脱身后自动跑回原位。
- 踩加速带冲刺 2.4 秒：速度 ×1.34，沿途障碍直接撞碎。
- 每跑满 **4500 米** 右侧出现守关 BOSS：角色停下，连点空格 / 点击画面蓄力，蓄满即击败并进入下一关（蓄力次数逐关 +2，立绘 7 个循环）。
- 其他系统：里程宝箱（奖励时间）、超级大笑（能量满自动触发 5 秒无敌）、磁铁 / 护盾 / 黄桃罐头、排行榜前 10、最佳纪录、每日任务、奶糖复活、章节主题轮换。

## 目录结构

```
├─ index.html            游戏入口（根目录直接可部署）
├─ 404.html              404 页面（Cloudflare Pages / GitHub Pages 通用）
├─ robots.txt
├─ js/                   运行时脚本（普通 <script>，无构建）
│  ├─ content.js         数值与关卡配置（RULES / OBSTACLES / PATTERNS / CHAPTERS / BOSSES）
│  ├─ rules.js           纯规则引擎（固定步长 1/120s，可复现种子，Node 可直接跑）
│  ├─ audio.js           Web Audio 音频导演（总线 / 状态机 / 流式 BGM / 合成音效）
│  ├─ gfx.js             贴图加载、背景拼装层、主角 / 障碍 / 道具 / 图标绘制
│  └─ main.js            输入、主循环、场景状态机、HUD / 菜单 / BOSS 界面、存档
├─ assets/               图片（webp）与音频（mp3）+ 素材清单
├─ deploy/cloudflare/    Cloudflare Pages 专用配置（_headers 缓存与安全响应头）
├─ .github/workflows/pages.yml  GitHub Actions：构建 dist/ 并发布到 GitHub Pages
├─ tools/                开发 / 测试脚本（不进入部署产物）
│  ├─ build-dist.mjs     生成纯净部署目录 dist/（含自检）
│  ├─ serve.mjs          本地静态服务器
│  └─ qa-*.mjs / audio-test.mjs / perf.mjs / art-shots.mjs …
├─ tests/rules.test.mjs  规则单元测试（Node，无需浏览器）
├─ qa/                   测试报告与截图产物（不进入部署产物）
├─ docs/deploy.md        部署手册（Cloudflare Pages / GitHub Pages）
├─ wrangler.toml         Cloudflare Pages 部署配置（pages_build_output_dir = ./dist）
└─ package.json          npm 脚本（无任何外部依赖）
```

## 开发与测试

```bash
npm test                 # 规则测试（Node，93 项）
npm run build            # 生成 dist/ 部署产物并自检
node tests/rules.test.mjs
node tools/qa-flow.mjs   # 以下浏览器 QA 需先启动本地服务器（tools/serve.mjs 8799 .）
node tools/qa-boss.mjs
node tools/qa-meta.mjs
node tools/qa-block.mjs
node tools/audio-test.mjs
node tools/perf.mjs
```

浏览器 QA 使用本机 Edge + `playwright-core`（仅测试需要，运行时零依赖）。

## 部署

### Cloudflare Pages（推荐）

先构建纯净产物 `dist/`（约 6.5 MB，只含 `index.html`、`404.html`、`robots.txt`、`js/`、`assets/`、`_headers`）：

```bash
npm run build            # 等价于 node tools/build-dist.mjs
```

然后任选一种方式：

1. **控制台 Git 集成**：Workers & Pages → Create → Pages → 连接 GitHub 仓库
   - Framework preset：`None`
   - Build command：`npm run build`
   - Build output directory：`dist`
   - 根目录留空；之后每次 push 自动构建发布。
2. **命令行直传（Wrangler）**：

```bash
npx wrangler login
npx wrangler pages deploy dist --project-name=nailong-kupao
# 或在项目根目录直接执行：npx wrangler pages deploy   （读取 wrangler.toml）
```

3. **控制台拖拽**：`npm run build` 后把 `dist` 文件夹拖进 Cloudflare Pages 的 Direct Upload。

### GitHub Pages（与 Cloudflare 同一套 dist 产物）

`.github/workflows/pages.yml` 已配置好：push 到 `main`（或手动运行 workflow）后，GitHub Actions 会执行 `npm run build` 并把 `dist/` 发布到 Pages，与 Cloudflare 走同一份纯净产物（不含 qa/tests/tools/docs）。

**只需做一次设置**：仓库 Settings → Pages → Build and deployment → Source 选 **GitHub Actions**。

- 发布地址：`https://yao3149213283.github.io/nailongkupao/`（项目子路径，相对路径已验证可用）。
- 每次 push 自动构建部署；`dist/` 不入库，由 Action 现场构建。
- 根目录的 `index.html`、`js/`、`assets/` 仍保留，所以如果暂时没切 Source，旧的「Deploy from a branch → main / (root)」方式也仍然能跑，不会出现青黄不接。
- Pages 会自动识别 `dist/404.html` 作为 404 页面。

更多细节（缓存策略、自定义域名、常见问题）见 [docs/deploy.md](docs/deploy.md)。
