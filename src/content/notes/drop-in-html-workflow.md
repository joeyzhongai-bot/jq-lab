---
title: 丢文件即发布的互动实验工作流
summary: 把任意单文件 HTML 小程序存进 public/experiments/<slug>/index.html，再补一张简短索引卡，即可在站内沙盒运行。
publishedAt: 2026-12-12
topic: 工作流
---

和 AI 协作做前端原型时，最常见的产物就是一个包含完整 HTML、CSS 与 JS 的单文件网页。如果每次都要把它拆成 React 或 Astro 组件，心理负担会立刻变重。

更好的方式是保留它的独立性：

1. 把制作好的 `index.html` 放进 `public/experiments/<slug>/index.html`。
2. 在 `src/content/lab/<slug>.md` 新建一条记录，写清楚 `title`、`summary`、`kind` 与 `embedUrl: /experiments/<slug>/index.html`。
3. 网站会自动为它生成独立的暗色演示页，提供站内 `iframe` 沙盒、全屏按钮以及新标签页独立打开入口。

如果实验用到了额外的静态数据或贴图，直接放在同一个 `public/experiments/<slug>/` 目录里并通过相对路径引用即可，不会和主站样式发生任何冲突。
