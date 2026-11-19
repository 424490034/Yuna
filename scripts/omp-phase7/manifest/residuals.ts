import type { Phase7Residual } from '../types';

/** 七期残余登记（与 42 号文档一致）。 */
export const RESIDUALS: Phase7Residual[] = [
  { id: 'R-TUI-01', type: '形态适配', owner: 'WS-71/76', closeCondition: 'TUI 子域全部有等价入口与实机证据' },
  { id: 'R-WEBKIT-01', type: '形态适配', owner: 'WS-73', closeCondition: 'Chromium/WebKit 真实页面与回退证据' },
  { id: 'R-PRO-01', type: '形态适配', owner: 'WS-74', closeCondition: '真实工具/不可用/拒绝三路径' },
  { id: 'R-RESEARCH-01', type: '产品限制', owner: 'WS-77', closeCondition: '有预算/停止/来源拒绝证据' },
  { id: 'R-LOCAL-01', type: '形态适配', owner: 'WS-77', closeCondition: '无模型/坏模型/超时降级证据' },
  { id: 'R-OVNFS-01', type: '形态适配', owner: 'WS-78', closeCondition: '虚拟/真实目录读写隔离证据' },
  { id: 'R-SPOTLIGHT-01', type: '产品限制', owner: 'WS-77', closeCondition: '本地排序与默认关闭证据' },
  { id: 'R-CURSOR-01', type: '形态适配', owner: 'WS-71', closeCondition: '可选桥关闭时主链无回归' },
  { id: 'R-WS71-01', type: '范围暂缓', owner: 'WS-71', closeCondition: '恢复 WS-71 并完成 CLI/TUI/Headless 命令面与实机证据' },
  { id: 'R-WS76-01', type: '范围暂缓', owner: 'WS-76', closeCondition: '恢复 WS-71 后完成 Graph/Stream/Live/Vibe/Widgets 证据' },
  { id: 'R-EDGE-01', type: '环境/回归', owner: 'WS-73/79.7', closeCondition: '真实 Edge/Chromium 启动与回退证据' },
  { id: 'R-LSP-01', type: '环境/回归', owner: '79.7/六期 L', closeCondition: '已安装服务器 + 拉取诊断实测' },
  { id: 'R-MODEL-SELECT-01', type: 'UI/回归', owner: '79.7', closeCondition: '条目 ID 与显式模型选择证据' },
  { id: 'R-BROWSER-S5-01', type: '环境/模型', owner: 'WS-73.8/79.4', closeCondition: 'browser 工具真实调用记录' },
  { id: 'R-PERF-S1S6-01', type: '性能', owner: '79.4', closeCondition: '复跑结果与判定记录' },
  { id: 'R-SSH-01', type: '平台', owner: '79.7', closeCondition: '补测证据或残余登记' },
  { id: 'R-PLATFORM-CU-01', type: '平台', owner: '79.7', closeCondition: '真机证据或残余登记' },
  { id: 'R-HEIC-01', type: '环境', owner: '79.7', closeCondition: '成功解码证据或残余登记' },
  { id: 'R-EXTERNAL-HOST-01', type: '环境', owner: 'WS-71.12/79.3', closeCondition: '外部宿主事件与 usage 证据' },
  { id: 'R-ADVISOR-01', type: '模型', owner: '79.7', closeCondition: '真实模型调用证据或残余登记' },
  { id: 'R-UI-WALK-01', type: 'UI', owner: '79.7', closeCondition: '走查记录与问题关闭' },
  { id: 'R-PKG-BASE-01', type: '不适用', owner: '79.2', closeCondition: '处置表与证据索引可复现' },
  { id: 'R-CRATES-01', type: '形态适配', owner: '79.2', closeCondition: '13 个 crate 全部有去向与证据' },
];
