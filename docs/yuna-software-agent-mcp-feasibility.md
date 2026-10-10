# yuna 控制专业软件（CAD/PS 等）技术调研报告

> 日期：2026-10-10
> 状态：调研完成，待决策（未进入方案设计）
> 结论：可行。推荐「软件插件桥 + MCP server」路线，通用桌面控制降级为兜底。

## 一、需求演进与调研范围

原始诉求经历了三轮收敛：

1. 初始：评估在 yuna 中集成桌面电脑控制（Computer Use）能力，候选为 UI-TARS 生态
2. 收敛一：要求「集成即用」，考察成品化形态（CLI / 独立 MCP server）
3. 收敛二（当前）：真实目标是**让模型控制 CAD、Photoshop 等专业软件进行设计/开发工作**，先调研业界实现方案

因此本报告覆盖三条线：通用桌面控制（UI-TARS 生态）、即用型成品（MCP server / CLI）、专业软件控制（业界成熟方案）。

## 二、业界现状：专业软件控制的共识架构

对 Blender / Photoshop / AutoCAD 三个方向的开源代表项目调研后，发现业界已形成高度一致的架构模式——**不给模型鼠标键盘，而是给软件装插件桥，模型经 MCP 协议直调软件原生 API**：

```
LLM Agent（自然语言规划）
   ↕  MCP 协议（工具按功能域划分）
MCP Server（协议转换、会话管理，独立进程）
   ↕  Socket / COM / UXP bridge
软件内插件（Blender addon / PS UXP plugin / AutoCAD COM dispatcher）
   ↕  软件原生 API（bpy / ExtendScript+UXP / COM+AutoLISP）
```

### 各软件代表方案

| 软件 | 项目 | 架构通道 | 规模/许可 |
|------|------|---------|-----------|
| Blender | ahujasid/blender-mcp | Blender addon + socket | ~30.3k stars，MIT，月下载约 79 万（标杆案例） |
| Photoshop / Premiere | mikechambers/adb-mcp | UXP plugin + MCP | PS 60+ 工具、PR 30+ 工具，production-ready，一套架构覆盖多 Adobe 应用 |
| Photoshop | alisaitteke/photoshop-mcp | MCP + UXP bridge（Neural Filters） | 128 工具 + 17 个 recipe workflow |
| AutoCAD | puran-water/autocad-mcp（及其 Codex Edition 衍生） | COM + AutoLISP 双后端 | MIT，支持 headless 直接产出 DXF |
| AutoCAD | mlightcad/cad-agent-plugin | Vercel AI SDK agent + CAD 工具调用 | 技术栈与本项目同源（Vercel AI SDK），参考价值高 |

### 从案例提炼的四条设计经验

1. **工具按功能域细粒度划分**：autocad-mcp 按 drawing/entity/layer/block/annotation 分组，不做一个万能工具
2. **高层 recipe 工具封装复合操作**：photoshop-mcp 的 17 个 recipe 将多步复合操作封装为单工具、单次撤销完成，大幅降低模型逐步操作的出错率
3. **保留代码执行逃生舱**：所有方案均提供 run-script 类工具（ExtendScript / Python / AutoLISP），覆盖长尾需求
4. **无头模式有独立价值**：autocad-mcp 可不开 GUI 直接产出 DXF，适合批处理

### 为什么不用通用桌面控制

CAD 绘图区、PS 画布属于自绘 UI，UIA 控件树拿不到语义，视觉坐标定位无法满足工程级精度。业界将桌面控制仅作为「软件无 API 时」的兜底，而非专业软件场景的主通道。

## 三、yuna 侧现状事实（调研结论）

| 能力 | 现状 | 关键位置 |
|------|------|---------|
| Agent 循环 | 已有（Vercel AI SDK streamText + stepCountIs + ToolSet） | src/main/utils/aiRuntime/ide/chat/ideChatService.ts |
| MCP 体系 | 完整（@modelcontextprotocol/sdk + McpClientRuntime/McpToolAdapter + 内置 browser/fetch/filesystem 等） | src/main/utils/aiRuntime/mcp/，独立路由 IdeMcpRpc |
| 工具注册 + 审批门 | 完整（omp 五件套带审批门与写前快照） | aiRuntime/ide/chat/agentApprovalCore.ts |
| 多模态视觉输入 | 已有（supportsVision 开关 + 图片附件链路） | aiRuntime/ide/chat/modelMultimodalCore.ts |
| 截图能力 | 已有独立 domain | src/main/utils/nodeServer/server/screenshot/ |
| 桌面自动化依赖 | 无（无 robotjs/nut-js/UIA），Electron ^42.11.3 | package.json |
| nodeServer 新增 domain 模式 | URL 枚举 + handler + router 映射三步 | nodeServer/consts/router.ts、router/<domain>/index.ts |

关键结论：**yuna 的 MCP 运行时、审批门、agent 循环全部现成，集成主工作在「软件插件 + MCP server」层的接入与生产化**。

## 四、关于 UI-TARS 生态的调研结论（保留为兜底）

- @ui-tars/sdk：Node.js 可运行，Operator 接口仅 screenshot() + execute() 两个方法；模型接受任意 OpenAI 兼容端点；默认 maxLoopCount 25
- 许可证：代码与模型权重均为 Apache-2.0，可商用；注意保留 NOTICE、不得使用其商标；UI-TARS-1.5 派生自 Qwen2.5-VL（同为 Apache-2.0），整条链无传染性许可
- nut.js（@ui-tars/operator-nut-js 的底层）：核心 Apache-2.0，OCR/图像搜索等高级插件为商业授权（本方案只用键鼠+截图，均在免费区）
- 集成风险：原生模块需 electron-rebuild 匹配 Electron 42 ABI 并加入 pnpm onlyBuiltDependencies 白名单（有 koffi 先例）
- 定位：**降级为 Phase 3 兜底**，仅当目标软件既无 API 又无插件生态时启用；若走独立进程/CLI 形态可绕开原生模块编译问题

## 五、推荐集成架构

```
Phase 1（打样）：复用既有 MCP 体系接入 1 个软件（推荐 Blender，MIT 可整体复用 blender-mcp）
Phase 2（平台化）：沉淀「软件接入模板」= 软件内插件 + MCP server + 注册配置
                使「控制 CAD/PS/XX」成为平台能力而非单次开发
Phase 3（兜底）：无 API 软件才启用 UIA/视觉方案（UI-TARS / FlaUI-MCP / desktop-touch-mcp）
```

### 分层职责与现成程度

| 层 | 职责 | 现成程度 |
|----|------|---------|
| yuna 平台层 | MCP 注册、审批门、上下文注入、流式进度 | 全现成 |
| MCP server + 软件插件层 | 协议转换、工具实现 | 开源现成但需安装与验收（Blender addon 需用户安装；AutoCAD COM 免插件；PS UXP 需部署） |
| 生产化加工层 | 工具裁剪扩展、审批、状态注入、稳定性 | 需自研（真正的开发量所在） |

### 生产化加工的四个必做项

1. **工具集裁剪与扩展**：按业务场景重组功能域工具，必要时新增自定义工具
2. **审批与安全**：软件操作无 git 兜底（删图层/改文件不可逆），必须走 agentApprovalCore 门控
3. **软件状态上下文注入**：将打开的文档、选中对象、图层结构等场景状态摘要注入对话上下文，否则模型盲操作
4. **稳定性加工**：错误处理、超时、断线重连、会话恢复（开源项目普遍粗糙）

## 六、工作量画像（粗估）

```
打通 Blender（复用 blender-mcp）    ≈ 2-3 天（安装、注册、审批接入、状态注入）
打通 AutoCAD（复用 autocad-mcp）    ≈ 3-5 天（COM 通道 + 工具裁剪）
打通 Photoshop（参考 adb-mcp 自研） ≈ 1-2 周（UXP 插件部署 + 工具设计）
沉淀软件接入模板                   ≈ 后续每个新软件 1-3 天
```

## 七、待决策项

1. **首选打通软件**：Blender（方案最成熟、MIT 可整体复用）/ AutoCAD（贴合工程场景）/ Photoshop（架构参考价值最高但 UXP 开发量大）
2. **审批粒度**：每个动作逐条确认 vs 任务级一次授权；删除/覆盖类操作是否强制二次确认
3. **兜底路线是否保留**：UI-TARS/桌面控制是否排入远期（建议保留设计占位，不排实现）

## 八、参考资料

- blender-mcp：https://github.com/ahujasid/blender-mcp
- adb-mcp（Adobe 多应用）：https://github.com/mikechambers/adb-mcp
- photoshop-mcp（128 tools）：https://github.com/alisaitteke/photoshop-mcp
- autocad-mcp：https://github.com/puran-water/autocad-mcp
- cad-agent-plugin：https://github.com/mlightcad/cad-viewer/tree/main/packages/cad-agent-plugin
- UI-TARS-desktop / @ui-tars/sdk：https://github.com/bytedance/UI-TARS-desktop （docs/sdk.md）
- Agent TARS CLI（serve 无头模式）：https://agent-tars.com
- nut.js（许可边界）：https://nutjs.dev
- FlaUI-MCP（Windows UIA MCP，兜底候选）：https://github.com/shanselman/flaui-mcp
