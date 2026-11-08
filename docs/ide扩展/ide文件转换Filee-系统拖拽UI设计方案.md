# Filee 系统拖拽转换 UI 设计方案（桌面 wallpaper）

> 前置：[ide文件转换Filee-UI设计方案.md](./ide文件转换Filee-UI设计方案.md)
> 定位：改造桌面 wallpaper 的文件拖入行为，拖入即弹出跟随光标的格式网格并立即转换

## 一、目标

桌面 wallpaper 拖入本地文件/文件夹后，不再直接打开，而是：

1. 跟随光标弹出格式网格
2. 只显示适配当前文件的可转换格式（多文件取交集）
3. 选择格式后立即转换（产物存源文件旁）
4. 网格内保留「打开」动作（原打开逻辑）
5. 转换结果 toast 提示，任务可在 IDE「转换内核」任务列表查看

## 二、已确认决策

| 决策项 | 结论 |
|--------|------|
| 宿主窗口 | 桌面 wallpaper（改造现有 `FileDropCard`） |
| 与原行为关系 | 完全替换为转换网格，网格内保留「打开」 |
| 网格形态 | 跟随光标弹窗，按分类分组的格式网格 |
| 搜索框 | 不提供（与上游 donut 一致） |
| 多文件 | 取 targets 交集；交集为空显示全部可写格式并提示 |
| 输出位置 | 源文件旁（不传 outputDir） |
| 反馈 | antd message toast |
| 文件夹 | 与 Filee 同款：作为 source 交给 CLI（转换该层可识别文件，不递归）；网格显示全部可写格式 |
| CLI 未安装 | 网格内仅文字提示（「打开」仍可用） |
| 「打开」位置 | 融入网格头部，不占用格式格位 |

## 三、架构

```
桌面拖入
  │ FileDragger.onResolve（现有）
  ▼
FileDropCard → useFileDropConvert（新增）
  ├─ 解析绝对路径（window.electron.utils.onQueryFilePath）
  ├─ /filee/cli/status 就绪判定
  ├─ /filee/formats(sources) 取 formats + targets 交集
  ├─ 记录 drop 坐标并打开 FileDropConvertMenu
  ▼
FileDropConvertMenu（新增，跟随光标）
  ├─ 头部：文件数/名称 + 「打开」文本按钮
  ├─ 网格：按 category 分组的格式按钮
  └─ 选择格式 → /filee/convert（源旁）→ message.success/error
```

## 四、文件清单

| 层 | 文件 | 说明 |
|----|------|------|
| 共享类型 | `src/shared/types/filee.ts` | 快照/格式/转换入参类型 |
| API | `src/renderer/src/apis/filee.ts` | 主渲染进程 hooks（cliStatus/formats/convert） |
| Hook | `wallpaper/themes/macos/hooks/useFileDropConvert.ts` | 路径解析、就绪门禁、格式加载、转换提交、菜单状态与坐标 |
| 组件 | `wallpaper/themes/macos/components/FileDropConvertMenu/index.tsx` | 跟随光标弹窗（styled-components + framer-motion） |
| 改动 | `wallpaper/themes/macos/components/FileDropCard/index.tsx` | 拖入改为转换入口 |
| 复用 | `wallpaper/themes/macos/hooks/useFileDropOpen.tsx` | 作为「打开」动作 |

## 五、交互规格

| 场景 | 行为 |
|------|------|
| 拖入 1~N 个文件 | 光标处弹网格；仅显示 targets 交集格式；头部显示「N 个文件」 |
| 交集为空 | 显示全部可写格式 + 提示「所选文件无共同目标格式」 |
| 拖入文件夹 | 作为 source 提交转换（该层可识别文件）；网格显示全部可写格式 |
| 混合文件+文件夹 | 文件参与交集；仅文件夹时全量 |
| 选择格式 | 立即 `/filee/convert`（源旁输出），toast 成功/失败，菜单关闭 |
| 点击「打开」 | 复用原逻辑（图片→预览、文件夹→资源管理器、文件→系统打开） |
| CLI 未安装 | 网格内文字提示「请先在 IDE 设置 → 工具 → 转换内核 安装」，仅「打开」可用 |
| 关闭 | Esc / 点击外部 / 选择后关闭 |
| 定位 | drop 坐标 fixed 定位；视口边缘翻转；最大高度滚动 |

## 六、视觉规范

- 弹窗背景/边框/文字沿用 wallpaper 主题变量；颜色令牌不足时补充到 `src/renderer/src/styles/Color.ts`
- 网格项：格式名（大写）+ 分类分组标题；紧凑间距，避免遮挡桌面
- 「打开」为头部右侧文本按钮，弱化视觉权重
- 明暗主题均需实机核对

## 七、边界与风险

| 风险 | 应对 |
|------|------|
| 格式加载约 560ms | 弹窗先显示 loading 骨架 |
| 文件夹无法按扩展名过滤 | 全量可写格式 + 提示 |
| 桌面无法直达 IDE 设置页 | `ide.openWindow` 仅支持 projectPath/filePath，未装时只做文字提示 |
| 大量格式 | 按 category 分组，网格内部滚动 |
| 路径解析失败 | toast 提示并中止 |
| 与 Dock 图标拖放冲突 | 仅改桌面空白区 `FileDropCard`，Dock 逻辑不动 |

## 八、测试

- 纯函数：路径扩展名提取、交集过滤、格式分组、光标定位钳制
- Hook：CLI 未装分支、交集为空回退、转换成功/失败 toast
- 手工：桌面拖入图片/文档/多文件/文件夹；明暗主题；边缘定位翻转；「打开」回归

## 九、实施顺序

1. 共享类型 + 主渲染 API hooks
2. 纯函数与单测（分组/交集/定位）
3. `useFileDropConvert` + 单测
4. `FileDropConvertMenu` 组件
5. 接入 `FileDropCard`，保留「打开」
6. 实机验证（桌面拖入全场景）+ lint/typecheck/rules:check
