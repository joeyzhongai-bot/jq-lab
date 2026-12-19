# Personal Website 域协作规范与「丢文件即发布」SOP

本目录存放 Joey 的个人实验室与内容发布网站源码（基于 Astro 5 静态生成，面向中国大陆云服务器部署）。

## 1. 隐私与内容隔离红线（硬规则）

- **严禁自动抓取私人目录**：网站只收录显式投入本目录的公开内容。严禁从 `Family/`、`Personal/Finance/`、`Personal/Health/`、`Personal/Life/` 或未脱敏的 `Primary Market/` 内部资料自动抓取或同步正文。
- **零境外 CDN 依赖**：所有字体（`@fontsource-variable/inter`、`@fontsource-variable/source-serif-4`）、样式、海报图片与互动实验脚本均须本地自托管，禁止引入 Google Fonts、unpkg、jsDelivr 或 YouTube 嵌入。

## 2. 四大频道「丢文件即发布」指南

新增公开内容时，按内容形态写入对应位置：

| 频道 | 存放路径 | 必填 Frontmatter 字段 |
|---|---|---|
| 文章 (`essays`) | `src/content/essays/<slug>.md` | `title`, `summary`, `publishedAt`, `topic`（可选 `featured`, `cover`, `readingMinutes`, `draft`） |
| 笔记 (`notes`) | `src/content/notes/<slug>.md` | `title`, `summary`, `publishedAt`, `topic`（可选 `draft`） |
| 视频 (`videos`) | `src/content/videos/<slug>.md` | `title`, `summary`, `publishedAt`, `duration`, `aspect` (`16:9` 或 `9:16`), `videoType` (`mp4` / `bilibili` / `external`), `poster` |
| 互动实验 (`lab`) | 1) HTML 放 `public/experiments/<slug>/index.html`<br>2) 索引卡放 `src/content/lab/<slug>.md` | `title`, `summary`, `publishedAt`, `kind`, `embedUrl: /experiments/<slug>/index.html`（可选 `status`, `featured`, `aspect`） |

## 3. 站点全局配置与备案

- 修改品牌名、Slogan、邮箱、微信号、导航、社交链接与工信部/公安备案号：编辑 `src/site.config.ts`。
- 修改生产域名（用于 `sitemap-index.xml` 与 `rss.xml`）：同步更新 `astro.config.mjs` 的 `site` 与 `src/site.config.ts` 的 `siteUrl`。

## 4. 本地预览与上线命令

```bash
npm run dev       # 启动本地开发服务器
npm run build     # 构建纯静态产物到 dist/
npm run preview   # 本地预览构建后的 dist/
./deploy/deploy.sh # 构建并增量 rsync 推送到中国大陆服务器（需先配置 deploy/.env.deploy）
```
