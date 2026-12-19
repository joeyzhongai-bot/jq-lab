---
title: 中英混排字号与行宽标尺
summary: 实时调节正文字号、行高倍数、ch 栏宽与标题比例的交互式排版标尺，支持一键复制 CSS 变量。
publishedAt: 2026-12-11
kind: 排版工具
embedUrl: /experiments/type-scale/index.html
status: 工具原型
featured: true
aspect: 4:3
---

为个人博客或研究报告定排版参数时，在浏览器开发者工具里反复改数值效率很低。这个小工具把最常用的四个排版旋钮放到一页里，方便在真实中英混排段落上直观对比。

## 适用场景

- 确定长文章的 `max-width`（`ch`）是否合眼。
- 验证中文字体与英文字体在同一行高下的节奏是否协调。
- 定稿后直接复制生成的 `:root` CSS 变量片段放进样式表。
