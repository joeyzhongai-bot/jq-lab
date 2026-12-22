---
title: 中国大陆服务器静态部署检查清单
summary: 上线前，检查外部资源、静态文件和网页的缓存设置、域名与备案信息，以及 404 页面。
archiveOnly: true
publishedAt: 2026-12-14
topic: 部署运维
---

在把静态网站推到国内云服务器前，按下面五项过一遍，能省掉大部分线上排查时间：

1. **核查构建产物中的外链**：构建后运行 `node deploy/check-resources.mjs dist`，检查网页和脚本是否引用了 `fonts.googleapis.com`、`unpkg.com`、`cdn.jsdelivr.net` 等域名。文章中用行内代码举例的域名会被跳过。
2. **开启 `/_astro/` 长效缓存**：Astro 构建出的带哈希 JS 与 CSS 文件名是不可变的，在 Nginx 里配置 `Cache-Control: public, max-age=31536000, immutable` 可以明显加快二次访问速度。
3. **HTML 页面不设强缓存**：入口 HTML 建议设为 `no-cache`，确保每次更新发布后访客立刻看到最新版本。
4. **补充域名与备案信息**：修改 `src/site.config.ts` 中的 `siteUrl`、`icpNumber` 与 `policeRecord`，页脚会自动渲染可点击的工信部备案链接。
5. **配置 404 页面**：在 Nginx server 块里加上 `error_page 404 /404.html;`，确保无效路径回到统一的站点 404 引导页。
