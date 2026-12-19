# JOEY LAB 个人网站

一个按「现代社论 / 独立刊物」风格搭建的个人实验室与内容沉淀网站，使用 Astro 5 纯静态输出，面向中国大陆云服务器做了零境外依赖优化。

## 快速开始

```bash
# 安装依赖
npm install

# 本地开发预览（默认 http://localhost:4321）
npm run dev

# 构建静态站点（输出到 dist/）
npm run build
```

## 自定义你的站点信息

打开 `src/site.config.ts`，直接修改：

- `brandName` / `brandSub` / `tagline`：工作室或个人实验室名称与定位
- `siteUrl`：你的正式域名（同时更新 `astro.config.mjs` 中的 `site`）
- `email` / `wechatId` / `links`：联系方式与社交主页
- `icpNumber` / `policeRecord`：工信部 ICP 备案号与公安备案号（留空不显示，填写后自动出现在页脚）

## 添加新内容

1. **发布文章**：在 `src/content/essays/` 新建 `.md` 文件。
2. **发布笔记**：在 `src/content/notes/` 新建 `.md` 文件（页面顶部会自动按 `topic` 生成筛选开关）。
3. **发布视频**：在 `src/content/videos/` 新建 `.md` 文件，支持本地或 OSS/COS `.mp4` 直链、Bilibili `bvid` 按需加载，以及跳转外部平台；同时支持 `16:9` 与 `9:16` 海报比例。
4. **发布互动实验**：把单文件网页放入 `public/experiments/<slug>/index.html`，并在 `src/content/lab/<slug>.md` 建立索引，站内会自动提供沙盒舞台、全屏按钮与新标签页入口。

## 部署到中国大陆服务器

1. 在服务器上安装 Nginx，参考 `deploy/nginx.conf.example` 配置站点根目录（例如 `/var/www/joey-lab`）。
2. 复制 `deploy/.env.deploy.example` 为 `deploy/.env.deploy` 并填写服务器 IP、端口、用户名与目标路径。
3. 执行 `./deploy/deploy.sh`，脚本会自动完成 `npm run build`、外链检查和 `rsync` 增量同步。
