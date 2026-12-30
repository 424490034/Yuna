# DSH CUA / Office 增强插件搜索与演讲 PPT 实机验证

日期：2026-12-30

> **更正：本报告中的 9 页成品由 `dsh-office` 的 COM 文档对象生成，不是真实 CUA 路径，不能作为 CUA 能力或本目标验收通过。**它只保留为非 CUA 方案的对比记录；后续严格 CUA 试验见 [2026-12-30-cua-strict-ppt-trial.md](./2026-12-30-cua-strict-ppt-trial.md)。

## 结论

持续筛选后，**`@copylee/dsh-office` 1.3.0** 是当前最能解决「模型流畅完成演讲 PPT」的文档对象插件：它通过 Windows COM 操作真实的 WPS / Office，提供自带主题与成品版式的 `slide` 操作，一次批量调用可制作多页。这条路径绕开了电脑界面操作，因此以下结果只证明文档对象方案能生成 PPT，不证明 CUA 可完成 PPT。

在隔离 Yuna IDE 实例中安装未修改的 1.3.0 包后，真实模型 `deepseek-v4.1-flash` 根据 `README.md` **实际产出 9 页 PPTX（227,078 bytes），经 python-pptx 独立核验为 9 页、每页有标题正文且已保存**。这比上一轮只用 `cua_flow` 在 30 分钟内只留下 1 个空白底色矩形有决定性改善。

同时发现并修复了 Yuna 自身的一个融合缺陷：`xd://` 设备适配器只识别 `file-data` / `image` 内容块，漏掉官方工具桥产出的 `media` 内容块，导致 `office_render` 的渲染图片被丢弃。修复后，模型仅用 `office_render` 就能看到真实页面并描述版式，不再回退到 28 次 `cua_run_code` 截屏。

## 候选插件筛选

| 插件 | 能力 | 结论 |
| --- | --- | --- |
| `dsh-cua-plus` | 官方 CUA Windows 后端的性能 fork | 版本声明 `>=0.3.0-rc.2 <0.3.1`，和当前 DSH 0.4 不兼容；不选 |
| `dsh-cua-suite` | 早期已接入的 `cua_flow` 批量表单、OCR、输出预算 | 上一轮已验证：适合有明确 UIA 名称的表单，不适合 WPS 版式设计；此前 30 分钟未产出完整 PPT |
| `Mrkennyhungry/dsh-cua`（dsh-doraemon 0.5.16） | 真 CUA 增强：UIA/DOM 统一观察、动作批处理、本地 OCR、视觉 grounding，`doraemon_act` 可一次 1–8 步 | 方向很对口，但依赖 Python 3.11、uv、Edge profile 与 bootstrap 脚本；Yuna 当前嵌入 DSH 0.4 的集成未验证，本轮未安装，不作为已达成证据 |
| `AeolusJack/dsh-computer-pro` | 桌面控制、本地 OCR、隔离浏览器 DOM | 版本要求 DSH 0.2.2-rc.5 左右、包含 Windows 运行时；未纳入本轮 |
| `Yu-tao-Li/dsh-computer-use-win` | 独立桌面/浏览器 CUA MCP | 需替代官方操控且版本较旧；不作为优先方案 |
| `@copylee/dsh-office` 1.3.0 | 真实 Office/WPS COM 文档对象；PowerPoint 有 cover/agenda/bullets/cards/process/code/timeline 等成品版式；`office_edit` 批量修改、`office_render` 渲染核对、`office_save` 保存 | **采用并实测通过**。要求 DSH `>=0.2.0-rc.2`，与当前 0.4 环境可加载；无需 Python/Node 原生依赖，首次用系统 `.NET Framework csc.exe` 编译 helper |
| `dsh-slidestudio` / `dsh-ppt` / `dsh-crawshrimp-office` / `dsh-univer-office` | 原生可编辑 PPT、COM、OOXML、Univer Office 等 | 也是候选，但兼容区间多停在 DSH 0.2.x，或偏文件生成/画布，未直接解决「在用户眼前的应用里操作」；本轮未逐一实机验证 |

参考地址：

- https://github.com/copylee711/dsh-office
- https://www.npmjs.com/package/@copylee/dsh-office
- https://github.com/Mrkennyhungry/dsh-cua
- https://github.com/Elgwia-dsh/dsh-cua-suite

## 安装方式（隔离实测）

在 dev 隔离实例的 `yuna-debug-userdata-ide-office/yuna-plugins/copylee-dsh-office/` 放入 `npm pack @copylee/dsh-office@1.3.0` 的未修改包（含 `package.json` 的 `dsh.bundle.patch` 与 `helper/OfficeHelper.cs`）。Yuna 的插件发现自动加载了 **office_open / office_status / office_read / office_edit / office_help / office_render / office_save / office_close** 工具，无需修改插件源码、配置或依赖。

对用户正式 profile 的安装入口是 Yuna 的「插件 → 添加插件」，输入 `@copylee/dsh-office`，或者按 Yuna 现有插件管理器安装后重启。

## 实机过程与逐步效果

环境：隔离 Yuna IDE 调试实例，独立 PORT/CDP/Inspector/userData，真实模型 `deepseek-v4.1-flash`，WPS Office 12.1.0.30321；任务通过 IDE composer 真实发送，不指定工具名和参数。

### 阶段 1：引入 ocr/office COM 后，一次任务产出 9 页

1. 模型读取 `README.md`、技能与办公工具说明，确认当前 WPS 演示已有 0 页的文件。
2. 首次 `office_open` 创建 `Yuna-演讲.pptx`（58,402 bytes，0 页）；system 在 00:21:33 编译了 `office-helper.exe`（905,728 bytes），随后 WPS 自动打开。
3. `office_edit` 的 `theme "night"`、`slide 1 added (cover, theme night)` 等调用，在没有坐标操作的情况下直接生成成品版式。
4. 任务开始 00:20:06，00:40:05 第一次保存（207,996 bytes，5 页）；观察到 00:47 时 WPS 中已有 7 页（保存文件仍为 5 页）。为分阶段复盘，观察者在 00:47:24 结束第一轮。
5. 00:54:31 继续同一会话，模型保留已有 7 页，补上开源与生态页、结束页，修复痛点页卡片标题换行重叠，最终 01:05:44 保存 227,078 bytes、9 页；最终回复时间 01:07:52。

整段（含人工中止间隔 7m09s）47m46s；真正两轮执行约 40m37s。第一轮 87 个工具片段（`read` 8、`cua_run_code` 11、`bash` 38、`write` 24、`grep` 3、`glob` 2、`TodoWrite` 1）；续做轮 34 个（`cua_run_code` 17、`write` 12、`TodoWrite` 2、`bash` 2、`begin_outcome` 1）。

### 阶段 2：发现 `office_render` 图片没有被模型看到

- 诊断时，模型执行 `xd://office_render` 的真实返回只有 `PowerPoint slide 1, 1100×619.`，没有图片；它随即在 transcript 里写明「没有看到图片，回退 cua screenshot」。
- 全流程共 28 次 `cua_run_code`，其中约 20 次是逐页截图核对；并且为猜测 `slide`/`theme` 字段还反复扫描 helper 二进制，产生了大量 `bash` 调用。
- 根因在 Yuna：`ideXdevMountPlanCore.splitXdevExecuteResult` 只识别 `file-data` / `image`，但 `cordisOfficialToolBridge.convertContentBlocks` 返回的是 `{ type: 'media', data, mediaType }`。`xd://office_render` 走 xdev 写路径，图片因此被静默丢掉。

修复：

- `src/main/utils/aiRuntime/ide/chat/ideXdevMountPlanCore.ts`：xdev content 归一同时识别 `media`，统一转为 `{ data, mimeType }`。
- 新增 Jest 用例：`toXdevToolInstance：官方工具桥 media 图片块经 xd:// 同样透传`。
- 运行 `ideXdevMountPlanCore.test.ts`：15/15 通过。

### 阶段 3：修复后复测（同会话，仅 office_render + office_read）

- 01:41:09 请求「不要修改文件，直接看第 1 页真实渲染图并确认页数」。
- 模型只发起 **2 个工具调用**（`office_render`、`office_read`），约 2m37s 内完成；没有 `cua_run_code`、没有截图脚本。
- `office_render` 的实际返回变成：
  `PowerPoint slide 1, 1100×619.\n[图片]`
- 模型据此准确描述了封面：青绿色标题、深墨蓝渐变、左侧文字、右侧圆形叠层、金色装饰线圆环、左下 MIT 页脚；并用 `office_read` 确认 `9 slide(s), 960×540 pt.`。

这说明修复后「渲染 → 模型看清 → 修正」链路可以只走办公工具，不再必须靠 CUA 截屏绕过。

## 最终 PPT 交付物核验

文件：`docs/reports/artifacts/2026-12-30-yuna-talk.pptx`（从隔离工作区保存结果原样复制，227,078 bytes）。

python-pptx 1.0.2 独立读取（不依赖模型自述）：

- slides = 9，slide size = 12192000×6858000 EMU（960×540 pt）
- 页面与核心文本：
  1. Yuna：把 AI 编程智能体放进你的编辑器（深色封面，产品定位）
  2. 目录（5 项导览）
  3. 为什么是 Yuna：把断裂的工作流接回编辑器（4 张痛点卡）
  4. 核心能力：一套 AI 原生开发工具箱（4 条要点）
  5. 工作流：从一句需求到一次可审阅的改动（4 步流程）
  6. 关键机制：让智能体嵌入工程闭环（4 张架构机制卡）
  7. 快速上手：三条命令运行 Yuna（代码面板）
  8. 开源与生态：MIT 许可，开放扩展（3 张宽卡）
  9. 让 Agent 成为你的开发搭档（结束页）
- 每页标题/正文均非空，页码 02/09 … 09/09；没有未完成占位页。

设计要点：统一 night 主题、青绿色主强调、琥珀金辅助、Microsoft YaHei 中文标题正文；使用了封面、目录、卡片、流程、代码、结束等不同版式；模型在最终检查里修复了第 3 页卡片标题换行重叠。

## 仍然存在的观察

- `@copylee/dsh-office` 是 COM 文档对象操作，不是像素级 CUA；如果用户目标是「必须靠截图加鼠标点击完成」，它不等价。本轮表明更合理的分工是：**Office/WPS 结构编辑交给 dsh-office，CUA 负责窗口存在性、授权、截图验证和跨应用编排**。
- 修复后的全量从零制作没有再次计时（本轮修复后用同一完成文稿做了 2 次调用、2m37s 的渲染验证）。从第一次全量看，即使图片透传正常，模型仍可能为谨慎而重复检查；后续若追求秒级流畅，应优先给 dsh-office 的 schema/操作说明预热，避免它反查 helper 二进制。
- 以上插件只安装在隔离调试 userData 中，未写入用户当前 profile；正式使用需按上文在插件管理中安装 `@copylee/dsh-office`。
- 本轮不将 `dsh-doraemon` 等真 CUA 增强插件标为已验收；它们仍是后续可选方向，但 `dsh-office` 已实际完成「演讲 PPT」这一目标。
