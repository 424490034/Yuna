# 前端测试：六页 / 主题 / 入口 / 互跳

> 覆盖 [design/17](../design/17-panel-architecture.md)、[design/18](../design/18-panel-visual.md)、[design/19](../design/19-panel-entry.md)、[design/32](../design/32-panel-view-layer.md)、[design/33](../design/33-panel-pages.md)
> 全部通过 CDP 实机驱动，截图留证。

## A. 入口与窗口

### TC-X-01 Dock 入口并列

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/19 2.1 |
| 步骤 | 打开桌面 Dock |
| 预期 | IDE 与 Harness 两个图标并列 |
| 证据 | Dock 截图 |
| 判定 | 两项都在且并列 |

### TC-X-02 点击开窗（单例复用）

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/19 2.1 |
| 步骤 | ① 点击 Harness 图标<br>② 再次点击 |
| 预期 | ① 首次开窗<br>② 再次聚焦（不新建） |
| 证据 | ① 窗口数=1<br>② 第二次后仍为 1 |
| 判定 | 单例 |

### TC-X-03 不加载重依赖

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/21 2.1 |
| 步骤 | 开窗后查网络请求 |
| 预期 | **无** monaco / xterm / antd-x 的大包加载 |
| 证据 | CDP Network 面板或 `performance.getEntriesByType('resource')` |
| 判定 | 无重依赖 |

**CDP 验证**：

```javascript
const heavy = performance.getEntriesByType('resource')
  .filter(r => /monaco|xterm/.test(r.name));
console.log('重依赖数:', heavy.length);   // 应为 0
```

## B. 主题继承

### TC-X-04 无硬编码颜色

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/18 5 节 |
| 步骤 | grep 前端源码 |
| 预期 | 无 `#fff` / `rgb(` / `rgba(` 等硬编码（令牌定义处除外） |
| 证据 | grep 结果 |
| 判定 | 零命中 |

```powershell
Select-String -Path 'src\renderer\packages\ide\src\features\harness\**\*.tsx' -Pattern '#[0-9a-fA-F]{3,8}\b|rgba?\(' | Where-Object { $_.Line -notmatch 'var\(--' }
```

### TC-X-05 明暗切换同步

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/18 3.2 |
| 步骤 | ① 记下 IDE 窗口 5 个关键元素颜色<br>② 切到亮色<br>③ 对比 Harness 窗口同元素 |
| 预期 | 两窗口颜色完全一致 |
| 证据 | 双窗口截图 + computedStyle |
| 判定 | 完全一致 |

**CDP 验证**：

```javascript
// 在 Harness 窗口执行
const bg = getComputedStyle(document.querySelector('[data-testid="panel"]')).backgroundColor;
const fg = getComputedStyle(document.body).color;
// 与 IDE 窗口同值对比
```

### TC-X-06 首帧无闪烁

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/18 3.2 |
| 步骤 | 冷启动 Harness 窗口，录屏 |
| 预期 | 首帧即正确主题色，无白闪/暗闪 |
| 证据 | 录屏或连续截图 |
| 判定 | 无闪烁 |

### TC-X-07 antd 令牌映射

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/18 3.3 |
| 步骤 | 打开一个含 antd 组件的页面（如 Settings 的 Modal） |
| 预期 | 圆角/阴影/色值与 `--void-*` 一致，非 antd 默认 |
| 证据 | computedStyle 对比 |
| 判定 | 令牌生效 |

## C. 六页信息架构

### TC-X-08 六页可切换

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/17 2.2 |
| 步骤 | 依次点击六个标签 |
| 预期 | 每页有内容，无空白 |
| 证据 | 六张截图 |
| 判定 | 六页齐全 |

### TC-X-09 刷新后停留原页

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/21 3.2 |
| 步骤 | 切到 Execution 页后刷新 |
| 预期 | 仍在 Execution 页 |
| 证据 | 刷新后截图 |
| 判定 | 路由记忆 |

### TC-X-10 Overview 只汇总不列明细

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/17 3.3 |
| 步骤 | 打开 Overview |
| 预期 | 每块只有数字 + 链接，无详细列表 |
| 证据 | 截图 |
| 判定 | 无明细列表 |

### TC-X-11 工单行统一三行高度

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/33 3.3 |
| 步骤 | 打开 Execution，量多个工单行高度 |
| 预期 | 所有行高度相同（含无动作按钮的行） |
| 证据 | 各行 offsetHeight |
| 判定 | 高度一致 |

**CDP 验证**：

```javascript
const heights = Array.from(document.querySelectorAll('[data-testid="ticket-row"]'))
  .map(el => el.offsetHeight);
console.log('唯一高度值:', [...new Set(heights)]);
// 应只有一个值
```

### TC-X-12 自动消息折叠

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/33 3.4 |
| 前置 | 工单收到 10 条 CI 消息 |
| 步骤 | 打开工单详情 |
| 预期 | 显示「N 条自动运行」，展开才见明细 |
| 证据 | 折叠前后截图 |
| 判定 | 已折叠 |

### TC-X-13 空态明确

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/17 3.5 |
| 步骤 | 清空数据后逐页查看 |
| 预期 | 每页有明确空态提示（非空白） |
| 证据 | 六张空态截图 |
| 判定 | 六页都有提示 |

## D. 交互与动作

### TC-X-14 动作按钮按阶段显示

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/33 2.5 |
| 步骤 | 观察不同阶段的工单行 |
| 预期 | 仅 blocked/failed/delivery 显示「重试」；open 显示「停止」 |
| 证据 | 各阶段截图 |
| 判定 | 显示正确 |

### TC-X-15 破坏性动作二次确认

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/33 5 节 |
| 步骤 | 点击「停止」 |
| 预期 | 弹出确认框，确认后才执行 |
| 证据 | 确认框截图 |
| 判定 | 有确认 |

### TC-X-16 Modal 挂在窗口容器

| 项 | 内容 |
|---|---|
| 覆盖功能 | AGENTS.md Modal 挂载规则 |
| 步骤 | 打开任意 Modal，查其挂载点 |
| 预期 | 挂在窗口容器内，非 `document.body` |
| 证据 | CDP 查父节点 |
| 判定 | 非 body |

**CDP 验证**：

```javascript
const modal = document.querySelector('.ant-modal-root');
console.log('父节点 id:', modal?.parentElement?.id);   // 应为窗口容器 id，非 body
```

### TC-X-17 请求期间 loading

| 项 | 内容 |
|---|---|
| 覆盖功能 | AGENTS.md Loading 强制规则 |
| 步骤 | 点击任一发起请求的按钮，观察 |
| 预期 | 请求期间按钮 loading，不可重复点击 |
| 证据 | 点击后立即截图 + 网络面板 |
| 判定 | 有 loading |

### TC-X-18 防重入

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/27 2.4 |
| 步骤 | 快速连点同一按钮 5 次 |
| 预期 | 只发 1 次请求 |
| 证据 | 网络面板请求数 |
| 判定 | 1 次 |

### TC-X-19 四类错误提示

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/27 2.3 |
| 步骤 | 分别制造：不可达 / 记录不存在 / 校验失败 / 用户拒绝 |
| 预期 | 四类各有不同提示 |
| 证据 | 四种错误截图 |
| 判定 | 四类区分 |

### TC-X-20 五秒轮询

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/27 2.5 |
| 步骤 | 停留在 Overview，用另一实例改数据 |
| 预期 | 5 秒内界面自动更新 |
| 证据 | 网络面板请求间隔 |
| 判定 | 约 5 秒 |

## E. 双向互跳

### TC-X-21 IDE → Harness（会话到工单）

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/19 2.5 |
| 步骤 | 在 IDE 会话头点「查看所属工单」 |
| 预期 | ① Harness 打开/聚焦<br>② 定位到该工单详情 |
| 证据 | 跳转后截图 |
| 判定 | 正确定位 |

### TC-X-22 Harness → IDE（工单到会话）

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/19 2.5 |
| 步骤 | 在工单详情点「打开会话」 |
| 预期 | IDE 打开并切到该会话 |
| 证据 | 跳转后截图 |
| 判定 | 正确切换 |

### TC-X-23 入口仅在属于工单时显示

| 项 | 内容 |
|---|---|
| 覆盖功能 | solution.md 14 章第 4 条 |
| 步骤 | ① 打开一个属于工单的会话<br>② 打开一个普通会话 |
| 预期 | ① 显示入口<br>② **不显示**入口 |
| 证据 | 两会话头部截图对比 |
| 判定 | 条件显示 |

### TC-X-24 单跳不递归

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/19 2.6 |
| 步骤 | IDE → Harness 跳转后观察 Harness 是否自动跳回 |
| 预期 | 不自动跳回，焦点稳定 |
| 证据 | 跳转后持续观察 10 秒 |
| 判定 | 无递归 |

### TC-X-25 未就绪窗口意图补推

| 项 | 内容 |
|---|---|
| 覆盖功能 | design/19 2.6 |
| 步骤 | 关闭 Harness 窗口后从 IDE 点「查看工单」 |
| 预期 | 新开 Harness 并在 ready 后定位到工单 |
| 证据 | 新窗口首屏即目标工单 |
| 判定 | 补推成功 |

## F. 视觉完整性

### TC-X-26 无空白区块

| 项 | 内容 |
|---|---|
| 覆盖功能 | AGENTS.md UI 完整性 |
| 步骤 | 六页逐页滚动到底 |
| 预期 | 无空白区块、无未渲染区域 |
| 证据 | 逐页滚动截图 |
| 判定 | 无空白 |

### TC-X-27 无重复标题/卡片/字段

| 项 | 内容 |
|---|---|
| 覆盖功能 | AGENTS.md UI 完整性 |
| 步骤 | 逐页检查 |
| 预期 | 无重复渲染 |
| 证据 | 截图 + DOM 查重 |
| 判定 | 无重复 |

### TC-X-28 字间行间不粘连

| 项 | 内容 |
|---|---|
| 覆盖功能 | AGENTS.md 视觉核对 |
| 步骤 | 明暗两主题逐页检查文字 |
| 预期 | 文字无粘连，间距正常 |
| 证据 | 高清截图 |
| 判定 | 无粘连 |

### TC-X-29 明暗双主题全页核对

| 项 | 内容 |
|---|---|
| 覆盖功能 | AGENTS.md 视觉核对 |
| 步骤 | 六页 × 明暗两主题 = 12 组截图 |
| 预期 | 全部可读、无对比度问题 |
| 证据 | 12 张截图 |
| 判定 | 12 组全过 |

## 前端汇总

| 用例 | 覆盖 | 状态 |
|---|---|---|
| TC-X-01~03 | 入口三项 | ☐☐☐ |
| TC-X-04~07 | 主题四项 | ☐☐☐☐ |
| TC-X-08~13 | 架构六项 | ☐☐☐☐☐☐ |
| TC-X-14~20 | 交互七项 | ☐☐☐☐☐☐☐ |
| TC-X-21~25 | 互跳五项 | ☐☐☐☐☐ |
| TC-X-26~29 | 视觉四项 | ☐☐☐☐ |
