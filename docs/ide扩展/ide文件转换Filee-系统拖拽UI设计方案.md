# Filee 系统拖拽转换 UI 设计方案（桌面 wallpaper）

> 前置：[ide文件转换Filee-UI设计方案.md](./ide文件转换Filee-UI设计方案.md)
> 定位：改造桌面 wallpaper 的文件拖入行为，拖入即弹出跟随光标的 Filee 风格圆盘（donut）并立即转换

## 一、目标

桌面 wallpaper 拖入本地文件/文件夹后，不再直接打开，而是：

1. 在落点弹出 Filee 同款圆盘
2. 主环按分类分组，悬停分类在外环展开该分类的可转换格式（多文件取 targets 交集）
3. 需要可选引擎的格式置灰，悬停展示「需要安装对应的转换引擎后可用」提示
4. 点击格式后立即转换（产物存源文件旁）
5. 中心圆展示文件名/数量，整圆即「打开」入口（原打开逻辑）
6. 转换结果 toast 提示，任务可在 IDE「转换内核」任务列表查看

## 二、已确认决策

| 决策点 | 结论 |
|--------|------|
| 宿主窗口 | 桌面 wallpaper（改造现有 `FileDropCard`） |
| 与原行为关系 | 完全替换为圆盘，中心圆保留「打开」 |
| 圆盘形式 | Filee 同款 donut：主环分类 + 悬停展开格式子环 |
| 搜索框 | 不提供（与上游 donut 一致） |
| 多文件 | 取 targets 交集；targets 为空但有 withEngines 时展示置灰格式；两者都缺省时回退全量可写格式 |
| 可选引擎 | `formats` 返回 `withEngines` 时对应格式置灰，悬停提示安装对应转换引擎 |
| 输出位置 | 源文件旁（不传 outputDir） |
| 反馈 | antd message toast |
| 文件夹 | 作为 source 交给 CLI（转换该层可识别文件，不递归）；圆盘显示全部可写格式 |
| CLI 未安装 | 圆盘中心提示「未安装转换内核」，中心圆仍可打开原文件 |
| 中心圆 | 文件名/数量 + 打开入口；点击即打开，不承担关闭 |
| 关闭方式 | Esc / 点击圆盘外部 / 选择格式后关闭 |
| 分类文案 | 中文分类名（图片/文档/电子书/PDF/文本…），格式名保持 PNG/JPG 等原名 |

## 三、架构

```
桌面拖入
  → FileDragger.onResolve（现有，解析绝对路径）
  → FileDropCard → useFileDropConvert（新增）
  ├─ /filee/cli/status 就绪判定
  ├─ /filee/formats(sources) → formats + targets 交集 + withEngines（可选引擎目标）
  ├─ 记录 drop 坐标并打开 FileDropConvertMenu（圆盘）
  → FileDropConvertMenu（新增，跟随光标）
  ├─ 主环：分类切片（中文名 + 格式数量）
  ├─ 子环：悬停分类展开该分类格式切片
  ├─ 中心圆：文件名/数量 + 「打开」
  └─ 选择格式 → /filee/convert（源旁）→ message.success/error
```

## 四、文件清单

| 类型 | 文件 | 说明 |
|------|------|------|
| 共享类型 | `src/shared/types/filee.ts` | 快照/格式/转换入参类型 |
| API | `src/renderer/src/apis/filee.ts` | 主渲染进程 hooks（cliStatus/formats/convert） |
| Hook | `wallpaper/themes/macos/hooks/useFileDropConvert.ts` | 就绪门禁、格式加载、转换提交、菜单状态与坐标 |
| 几何 | `wallpaper/themes/macos/utils/donutGeometry.ts` | 半径/角度常量、扇区 path、子环扇开、定位钳制、分类中文名 |
| 纯逻辑 | `wallpaper/themes/macos/utils/fileDropConvertModel.ts` | 扩展名提取、targets/withEngines 过滤、引擎缺失标记、分类分组 |
| 环组件 | `wallpaper/themes/macos/components/FileDropConvertMenu/DonutRing.tsx` | 单层环渲染（均分主环 / 扇形子环） |
| 中心圆 | `wallpaper/themes/macos/components/FileDropConvertMenu/CenterHub.tsx` | 文件名/数量 + 打开入口 |
| 状态 Hook | `wallpaper/themes/macos/components/FileDropConvertMenu/hooks/useDonutMenuState.ts` | 定位钳制、分类展开、切片构建、标题文案、关闭逻辑 |
| 弹窗 | `wallpaper/themes/macos/components/FileDropConvertMenu/index.tsx` | 圆盘组装与渲染 |
| 样式 | `wallpaper/themes/macos/components/FileDropConvertMenu/styles.ts` | 圆盘/切片/标签/中心圆样式 |
| 改动 | `wallpaper/themes/macos/components/FileDropCard/index.tsx` | 拖入改为圆盘入口 |
| 提示样式 | `wallpaper/themes/macos/components/FileDropCard/styles.ts` | 拖拽提示/捕获层样式 |
| 主题令牌 | `wallpaper/themes/macos/index.css` | 圆盘主题令牌（`--theme-donut-surface` / `--theme-on-accent` / `--theme-overlay`） |
| 复用 | `wallpaper/themes/macos/hooks/useFileDropOpen.tsx` | 作为「打开」动作 |

## 五、交互规则

| 场景 | 行为 |
|------|------|
| 拖入 1~N 个文件 | 落点弹出圆盘；主环显示分类；默认展开第一个分类；子环显示 targets 与 withEngines 的并集 |
| 悬停分类 | 主环切片外弹并高亮，外环切换为该分类的格式子环 |
| 点击分类 | 展开该分类子环（不直接转换） |
| 点击格式 | 立即 `/filee/convert`（源旁输出），toast 成功/失败；成功关闭，失败保留并提示 |
| 引擎缺失 | `withEngines` 中的格式置灰不可点击，悬停展示 title「需要安装对应的转换引擎后可用」 |
| 全部格式需引擎 | 中心圆提示「需安装转换引擎」，格式仍以置灰态展示 |
| targets 为空 | 有 withEngines 时展示置灰格式；无任何目标信息时回退全量并提示「已显示全部格式」 |
| 拖入文件夹 | 作为 source 提交转换（该层可识别文件）；圆盘显示全部可写格式 |
| 混合文件+文件夹 | 文件参与交集；仅文件夹时全量 |
| 点击中心圆 | 复用原逻辑打开（图片→预览、文件夹→资源管理器、文件→系统打开） |
| CLI 未安装 | 中心圆提示「未安装转换内核」，中心圆仍可打开；占位环展示 |
| 加载格式 | 中心圆显示「加载转换格式…」+ 加载指示；占位环展示 |
| 关闭 | Esc / 点击圆盘外部 / 选择格式后关闭 |
| 定位 | 以落点为圆心 fixed 定位；按含标签横向溢出与悬停外弹的可见半径向内钳制；窗口尺寸变化重算 |

## 六、视觉规范（Filee donut）

- 主环：外半径 150px、内半径 63px（孔比 0.42），按实际分类数均分，切片间隙 3px，悬停外弹 7px
- 子环：内半径 158px、外半径 214px，切片间隙 2px，悬停外弹 5px；子切片最小宽度 44px，过密时最多铺满一圈
- 切片：`--theme-donut-surface` 玻璃底 + `--theme-glass-border` 1px 边框；悬停叠加 `--theme-accent` 82% 强调，标签转 `--theme-on-accent`；引擎缺失时路径与标签透明度 0.45
- 主环标签：中文分类名 12px/600 + 格式数量 10px；子环标签：格式名 10px/600，长名自动换行，溢出裁剪
- 定位钳制半径按「子环标签中心半径 + 标签半宽 + 悬停外弹 + 余量」计算，保证展开子环与标签不越出视口
- 中心圆：直径 122px，`--theme-donut-surface` 玻璃底 + 1px 边框 + 阴影；文件名 12px/600（最多 2 行）、状态 10px、底部「打开」10px accent
- 圆盘画布：484×484（含子环与阴影余量）；中心圆与主环同心
- 明暗主题均需实机核对；分类与格式文案不得粘连、不得溢出切片

## 七、边界与风险

| 风险 | 应对 |
|------|------|
| 格式加载慢（560ms） | 圆盘先显示占位环 + 中心圆加载提示 |
| 文件夹无法按扩展名过滤 | 全量可写格式 + 提示 |
| 桌面无法直达 IDE 设置 | CLI 未装时仅文字提示，中心圆仍可打开 |
| 大量格式 | 分类主环 + 子环；子切片最小宽度 44px，标签 2~3 行换行 |
| 可选引擎未安装 | `withEngines` 格式置灰 + title 提示；不发起转换请求 |
| 路径解析失败 | toast 提示并中止 |
| 与 Dock 图标拖放冲突 | 仅改桌面空白处 `FileDropCard`，Dock 逻辑不动 |
| 壁纸窗口后台渲染节流 | 圆盘不依赖 rAF 入场动画，渲染即完整可见 |

## 八、测试

- 纯函数：路径扩展名提取、targets/withEngines 过滤、引擎缺失标记、分类分组、扇区 path、子环扇开、定位钳制、分类中文名
- 组件：CLI 未装、加载态、分类/格式渲染、悬停切换分类、全量回退、引擎缺失置灰与 title、打开、Esc/外部关闭、转换中禁用、键盘 Enter、空态
- 手工：桌面拖入图片/文档/多文件/文件夹；明暗主题；边缘定位（含展开子环）；中心圆打开；子环格式点击转换；未装引擎格式置灰与提示

## 九、实施顺序

1. 共享类型 + 主渲染 API hooks
2. 纯函数与单测（分组/交集/几何/定位）
3. `useFileDropConvert` + 单测
4. `donutGeometry` + `DonutRing` + `CenterHub` + `FileDropConvertMenu`
5. 接入 `FileDropCard`，保留「打开」
6. 实机验证（桌面拖入全场景）→ lint/typecheck/rules:check
