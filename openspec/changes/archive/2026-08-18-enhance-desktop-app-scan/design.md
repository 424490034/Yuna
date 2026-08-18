---
archived-with: 2026-08-18-enhance-desktop-app-scan
pulse_change: enhance-desktop-app-scan
ui_mode: taste-skill
role: ui-design
canonical_spec: openspec
---

# UI Design: 开机扫描进度展示（BootScreen）

> Taste-Skill 模式 · 变更 `enhance-desktop-app-scan` 的唯一前端 UI 增量。
> 原则：**不重建开机画面视觉语言**，仅在现有极简深色体系内增加「扫描进度」信息层。

## 设计基调（沿用现有引导界面体系）

- 载体：`src/renderer/src/components/containers/background/index.tsx` 的 `BootScreen` +
  `back.scss`（现有 `.bootscreen` 深黑 `#010001`、`place-items: center`、`cursor: progress`）。
- 元素：`img/bootlogo` 180px 宽 Logo + 现有白色细线 SVG 进度环（`#loader` / `.progressRing`，
  `stroke: white`、`stroke-width: 2px`、自旋动画）。
- 拨杆约束（taste-skill）：
  - 无阴影、无渐变背景、无圆角卡片、无彩色强调色。
  - 纯文字 + 细线环；白色系，低透明度层次。
  - 字体沿用系统默认无衬线；字重 300/400；字号 12–14px。
  - 间距用 8px 基数（mt-48 → 进度行距 16px）。

## 新增信息层（进度行）

位于进度环下方（`#loader` 之后），垂直居中整体保持 grid place-items center：

- **主文本**：`正在加载桌面应用 {percent}%` — 白 `rgba(255,255,255,0.85)`，13px，字重 400。
- **副文本**：当前应用名 `currentName` — 白 `rgba(255,255,255,0.55)`，12px，字重 300，
  单行 `text-overflow: ellipsis`，最大宽度 260px。
- 状态边界：`status === 'done'` 时主文本切换为 `正在进入桌面`；`status === 'error'` 时显示
  `应用加载失败，正在进入桌面`（均为兜底瞬态，随后立即 `WALLBOOTED`）。
- 交互：全程 `cursor: progress`，无按钮、无点击目标。

## 样式落点（back.scss 追加）

`.bootscreen .progress-info`（flex column，gap 4px，margin-top 16px，text-align center）。
不新增任何全局 class 之外的作用域；不修改 `.bootscreen` / `.progressRing` 既有规则。

## 不做的事

- 不调整 Logo、进度环动画、背景色、窗口进入桌面动画（`WALLBOOTED` 后由 Board 现有过渡处理）。
- 不使用 antd 组件、不引入图片资源、不新增主题 token。