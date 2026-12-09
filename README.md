# 抽个表情 · Framekit

浏览器端「视频抽帧 → 表情包」工具：上传或录一段视频，自动抽帧并推荐最像表情包的几帧，挑好之后加文字、贴纸、套风格，一键导出可直接上传微信/抖音的素材包。视频全程不出本机，不上传服务器。

- 线上地址：https://framekit-hva9bheq.manus.space
- 设计风格：糖果马卡龙

## 功能

- **抽帧与推荐**：等间隔抽帧 + 清晰度/表情/构图打分，推荐墙一眼挑图，未推荐的帧也能自选补位
- **一致性检查**：批量检查亮度、尺寸、人脸位置，避免一组表情包风格跳脱
- **批量加工**：统一裁切正方形、统一描边、统一风格
- **文字与贴纸**：文字预设（白字黑边、黄字、黑底胶囊）、字体与手写效果、竖排文字、波浪边贴纸、自定义样式可存为预设
- **画风**：原图正方形为默认，另有多种可选风格（B4 AI 抠图按要求未做）
- **导出**：PNG 素材包（含 240×240 微信表情主图规格说明），ZIP 一键下载
- **PWA**：可安装到桌面，离线可用；顶栏「安装」按钮按需唤起原生安装
- **微信/抖音**：两家均无公开的表情包投稿 API，导出后走网页手动批量上传，工具内附上传步骤指引

## 技术栈

React 19 + TypeScript + Vite + zustand，Canvas/OffscreenCanvas 做帧处理，Service Worker + Manifest 做 PWA，Playwright 做回归实测。

## 本地运行

```bash
pnpm install
pnpm dev      # http://localhost:3000
pnpm build
```

## 文档

- [路线图](docs/roadmap.md)
- [小猫视频抽帧指南](docs/cat-video-extraction-guide.md)
- [上线更新日志 v1.2](docs/release-notes-2026-12-07.md)
- [发布海报](docs/release/poster-2026-12-07.png)
- [风格预览](docs/style-mockups/)

## 说明

仅供个人制作表情包使用，请确保素材版权与肖像权合规。
