---
title: 竖屏社论影像排版测试（9:16）
summary: 竖幅海报保留 9:16 原始构图。这里展示的是画幅效果，暂时没有正片。
publishedAt: 2026-12-13
duration: 01:45
aspect: 9:16
videoType: external
demo: true
poster: /posters/video-vertical.jpg
featured: true
---

在实际发布里，竖屏短视频往往发在视频号、抖音或小红书，而网站承担「长期目录 + 配套文字脚本」的角色。

## 如何使用这个模板

1. 如果你有可直接托管在国内 OSS / COS 或本地 `public/videos/` 下的 `.mp4` 文件，把 `videoType` 改为 `mp4` 并填上 `src` 路径，页面会自动渲染原生 `<video>` 播放器。
2. 如果是 Bilibili 投稿，把 `videoType` 改为 `bilibili` 并填入 `bvid`（例如 `BV1xx411c7mD`），访客点击按钮后才会按需加载播放器，不会拖慢首页和列表打开速度。
3. 如果是视频号或小红书，保持 `videoType: external` 并填好 `externalUrl` 即可。
