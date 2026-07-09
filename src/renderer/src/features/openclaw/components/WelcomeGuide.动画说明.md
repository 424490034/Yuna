# WelcomeGuide 组件动画效果说明

## 动画效果概述

WelcomeGuide 组件实现了流畅的入场动画和交互效果，使用 framer-motion 和 styled-components 实现。

## 实现的动画效果

### 1. 页面加载时的入场动画（Stagger 效果）

#### 卡片入场动画
- **效果**：卡片从下方淡入并缩放
- **时长**：0.5 秒
- **缓动函数**：cubic-bezier(0.4, 0, 0.2, 1)
- **实现方式**：使用 framer-motion 的 `motion.div` 组件

#### Logo 入场动画
- **效果**：Logo 从缩小状态淡入
- **延迟**：0.1 秒
- **时长**：0.5 秒

#### 标题入场动画
- **效果**：标题从下方滑入
- **延迟**：0.2 秒
- **时长**：0.4 秒

#### 描述入场动画
- **效果**：描述文本从下方滑入
- **延迟**：0.3 秒
- **时长**：0.4 秒

### 2. 功能项的交错动画

每个功能项都有独立的入场动画，通过 `index` 参数控制延迟时间：

- **效果**：从下方滑入并淡入
- **延迟**：每个项延迟 0.1 秒（第一项 0.4s，第二项 0.5s，第三项 0.6s）
- **时长**：0.5 秒
- **悬停效果**：
  - 向上移动 2px
  - 背景色变化
  - 添加阴影效果

### 3. 按钮悬停动效

#### 主按钮（开始引导）
- **悬停效果**：
  - 缩放至 1.02 倍
  - 向上移动 2px
  - 添加蓝色阴影（0 8px 16px rgba(44, 104, 255, 0.3)）
  - 涟漪扩散效果（白色半透明圆形扩散）
- **点击效果**：
  - 缩放至 0.98 倍
  - 阴影减弱

#### 次要按钮（跳过引导）
- **悬停效果**：
  - 缩放至 1.01 倍
  - 向上移动 1px
  - 背景色变化
- **点击效果**：
  - 缩放至 0.99 倍

### 4. 减少动画偏好支持

组件完全支持 `prefers-reduced-motion` 媒体查询：

- **检测方式**：使用 `window.matchMedia('(prefers-reduced-motion: reduce)')`
- **行为**：
  - 当用户偏好减少动画时，禁用复杂动画
  - 保留基本的淡入效果
  - 移除悬停和点击的变换动画
  - 使用 CSS 的 `@media (prefers-reduced-motion: reduce)` 作为后备

## 技术实现细节

### 使用的库

1. **framer-motion**：用于实现流畅的 JavaScript 动画
   - `motion.div`：动画容器组件
   - `AnimatePresence`：动画出场管理
   - `ReducedMotion`：减少动画偏好支持

2. **styled-components**：用于样式定义
   - CSS 关键帧动画
   - 条件样式
   - 主题颜色集成

### 性能优化

1. **使用 `useCallback` 和 `useMemo`**：避免不必要的重新渲染
2. **CSS 硬件加速**：使用 `transform` 和 `opacity` 属性
3. **动画配置常量**：避免在渲染时创建新对象
4. **条件动画**：根据用户偏好动态启用/禁用动画

### 代码结构

```
WelcomeGuide.tsx              # 主组件文件
├── 动画配置常量              # ANIMATION_CONFIG
├── 功能项组件                # FeatureItemRow
└── 主组件                    # WelcomeGuide

WelcomeGuide.styled.ts        # 样式文件
├── 关键帧动画                # fadeIn, slideUp, scaleIn
├── 样式组件                  # LogoContainer, Title, etc.
└── 响应式支持                # @media (prefers-reduced-motion)
```

## 使用示例

```tsx
import { WelcomeGuide } from './components/WelcomeGuide';

function App() {
  const handleComplete = () => {
    console.log('跳过引导');
  };

  const handleStartSetup = () => {
    console.log('开始引导');
  };

  return (
    <WelcomeGuide
      onComplete={handleComplete}
      onStartSetup={handleStartSetup}
    />
  );
}
```

## 动画时间线

```
0.0s  ──────────── 卡片开始入场
0.1s  ───── Logo 开始入场
0.2s  ─ 标题开始入场
0.3s  ─ 描述开始入场
0.4s  ─ 功能项容器开始入场
0.4s  ─ 功能项 1 开始入场
0.5s  ─ 功能项 2 开始入场
0.6s  ─ 功能项 3 开始入场
0.7s  ─ 按钮容器开始入场
```

## 可访问性

- ✅ 支持键盘导航
- ✅ 支持 `prefers-reduced-motion` 媒体查询
- ✅ 语义化 HTML 结构
- ✅ 适当的颜色对比度
- ✅ 动画不会影响内容可读性
