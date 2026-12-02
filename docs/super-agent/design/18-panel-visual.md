# 18 面板视觉与主题

> 覆盖 solution.md：10.3 视觉与主题
> 依据：Yuna 现有主题体系 + 原型面板原则第 7 条

## 1. 采用什么设计

**零新建配色。Harness 界面完全消费 IDE 现有主题令牌，与 IDE 共享同一套外观初始化管线。**

```
yunaEntry (ideEntry.tsx)              harnessEntry.tsx
        │                                   │
        ├── hydrateLocalStore()             ├── （同样调用）
        ├── readInitialWindowThemeSnapshot  ├── （同样调用）
        ├── applyAppearanceSettingsToDom    ├── （同样调用）
        ├── data-ui-style / data-color-scheme
        └── 加载 styles/*.css               └── 加载同一批 css
                    │                                   │
                    └───────────┬───────────────────────┘
                                ▼
                    同一套 --void-* 令牌生效
```

## 2. 采用什么方案

### 2.1 令牌消费清单（Yuna 实测值）

| 类别 | 令牌 | 暗色 | 亮色 |
|---|---|---|---|
| 背景 0（应用底） | `--void-bg-0` | `#111111` | `#f5f5f7` |
| 背景 1（面板） | `--void-bg-1` | `#161616` | `#ffffff` |
| 背景 2（浮层） | `--void-bg-2` | `#1c1c1c` | `#ffffff` |
| 背景 3（悬浮） | `--void-bg-3` | `#242424` | `#e8e8ed` |
| 主文本 | `--void-fg-0` | `#f4f4f5` | `#1d1d1f` |
| 次文本 | `--void-fg-1` | `#d6d6dc` | `#3a3a3c` |
| 三级文本 | `--void-fg-2` | `#a1a1aa` | `#636366` |
| 禁用文本 | `--void-fg-3` | `#71717a` | `#8e8e93` |
| 强调色 | `--void-accent` | `#8b93ff` | `#0a84ff` |
| 聚焦环 | `--void-ring` | `#818cf8` | `#139cff` |
| 边框 | `--void-border` | `#2a2a2a` | `#d2d2d7` |
| 软边框 | `--void-border-soft` | `rgba(255,255,255,.06)` | `rgba(0,0,0,.06)` |
| 成功 | `--void-status-success` | `#4ade80` | `#16a34a` |
| 危险 | `--void-status-danger` | `#f87171` | `#dc2626` |
| 警告 | `--void-status-warning` | `#fbbf24` | （亮色另有） |

出处：`yuna:src/renderer/packages/ide/src/features/yuna/styles/index.css#L75-L172`。

### 2.2 派生面板令牌

对于卡片、浮层、玻璃质感，用 `tokens.css` 的派生令牌而非自造：

| 令牌 | 用途 |
|---|---|
| `--color-bg-surface` / `-elevated` / `-hover` | 面板层级 |
| `--surface-panel-bg` | 面板背景（含透明度） |
| `--surface-panel-bg-strong` | 强面板背景 |
| `--surface-card-bg` | 卡片背景（含渐变） |
| `--surface-popover-bg` | 浮层背景 |
| `--surface-control-bg` / `-hover` / `-active` | 控件三态 |
| `--shadow-floating` / `-popover` / `-toolbar` | 三级阴影 |
| `--radius-window` / `-panel` / `-control` / `-chip` | 四级圆角 |

出处：`yuna:src/renderer/packages/ide/src/features/yuna/styles/tokens.css#L13-L47`。

### 2.3 外观初始化必须与 IDE 完全一致

```ts
// harnessEntry.tsx 必须执行与 ideEntry.tsx 相同的初始化序列
1. hydrateLocalStore()                                    // 偏好水合
2. readInitialWindowThemeSnapshot(readWindowThemeSearchString(), { prefersDark })
3. document.documentElement.setAttribute('data-ui-style', APP_UI_STYLE)
4. document.documentElement.setAttribute('data-color-scheme', initialScheme)
5. applyAppearanceSettingsToDom(initialThemeSnapshot.appearanceSettings, initialScheme)
```

出处：`yuna:src/renderer/packages/ide/ideEntry.tsx#L127-L172`。

**为什么必须完全一致**：任一步顺序不同，两个窗口在主题切换后会出现短暂（或永久）不一致。

### 2.4 样式文件引入清单（与 IDE 对齐）

```ts
// harnessEntry.tsx
import '@fontsource/inter/400.css';  // 400/500/600/700
import './src/features/yuna/styles/index.css';
import './src/features/yuna/styles/tokens.css';
import './src/features/yuna/styles/theme-dark.css';
import './src/features/yuna/styles/theme-light.css';
import './src/features/yuna/styles/motion.css';
```

出处：`yuna:src/renderer/packages/ide/ideEntry.tsx#L52-L64`。

**不引入**：`mac-codex.css`（macOS 专属外观）、`terminal-window.css`（终端窗口专属）。

### 2.5 已知陷阱：`var()` 冻结

Yuna 已记录的 Chromium 148 (Electron 42) 缺陷：

> 当元素同时满足「边框色来自 `var()`」+「`border-color` 出现在 `transition` 列表」时，主题切换后该属性的 `var()` 替换值会永久滞后一个主题周期（portal 挂 body 的 antd Modal 内元素必现）

**对策**（已在 IDE 实装）：`applyAppearanceSettingsToDom` 的 `withThemeTransitionGuard` —— 写入变量前禁用全局过渡，强制同步重算后立即清空。

**Harness 界面要求**：所有 `documentElement` 自定义属性写入必须在该 guard 内进行；不得自行写 `documentElement.style.setProperty`。

## 3. 为什么这样设计

### 3.1 为什么零新建配色

如果 Harness 自建一套颜色：

- 用户在两个窗口间切换时会感到「不是同一个应用」
- 主题切换要维护两处映射
- 新增配色令牌会稀释现有体系

继承后：**改一次主题，两个窗口同时变**。

### 3.2 为什么要求初始化序列一致

主题初始化涉及「偏好水合 → 快照读取 → DOM 属性写入 → CSS 变量注入」四步。任一步顺序不同，都会导致首帧颜色不同或切换滞后。

原型面板原则第 7 条也要求：`Use DeepSeek Harness design tokens and control behavior. The same information should look the same throughout the panel.`

### 3.3 为什么不用 antd 默认主题

Yuna 的 `--void-*` 体系与 antd 默认主题是两套。如果 Harness 用 antd 默认，会出现：

- 圆角不一致（antd 6px vs `--radius-control` 14px）
- 阴影不一致
- 暗色模式色值不同

必须通过 antd 的 `ConfigProvider` 把设计令牌映射到 antd token，而不是裸用。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 视觉统一 | 两窗口无缝切换 |
| 维护单点 | 主题改动只做一处 |
| 首帧一致 | 同一初始化序列，无闪烁 |
| 状态色语义复用 | 成功/危险/警告直接用现有令牌 |
| 已知缺陷有对策 | 继承 `withThemeTransitionGuard` |

## 5. 设计约束（写入 DoD）

- [ ] 零硬编码颜色，全部消费 `--void-*` 或 `tokens.css` 派生令牌
- [ ] 所有 `documentElement` 属性写入在 `withThemeTransitionGuard` 内
- [ ] antd 组件通过 `ConfigProvider` 映射令牌，不裸用默认主题
- [ ] 明暗切换后 10 个以上关键元素颜色与 IDE 一致（实机核对）
- [ ] 不自造圆角/间距/字号，复用 `--radius-*` 与既有类

## 6. Yuna 落点

| 项 | 落点 |
|---|---|
| 样式文件 | 新增 `features/harness/styles/harness.css`，只写布局，不写颜色 |
| 初始化 | `harnessEntry.tsx` 复用 `ideEntry.tsx` 的初始化函数（抽公共函数） |
| antd 主题 | `features/harness/providers/HarnessThemeProvider.tsx`，映射 `--void-*` 到 antd token |
| 共享组件 | 优先复用 `features/yuna/components/common/*` |

**建议抽取**：目前主题初始化逻辑在 `ideEntry.tsx` 内联。建议先抽成 `features/yuna/utils/themeBootstrap.ts`，两个入口共用，避免重复代码漂移。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 配色来源 | 继承 IDE | 新建一套 | 视觉统一、维护单点 |
| 初始化 | 抽公共函数 | 各自复制 | 防漂移 |
| antd | 映射令牌 | 裸用默认 | 圆角阴影不一致 |
| 样式范围 | 只写布局 | 也写颜色 | 颜色全由令牌控制 |
