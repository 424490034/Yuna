import type { Phase7Unit } from '../types';

/** 七期工作流基线。 */
export const PHASE7_WORKFLOW_UNITS: Phase7Unit[] = [
  { id: 'phase7:WS-71', kind: 'phase7-workflow', title: 'CLI/TUI/Headless 宿主面', domain: 'cli', localCandidates: [], evidencePaths: [], residualId: 'R-WS71-01', status: 'planned', note: '本轮暂缓，保留 96% 路线图目标' },
  { id: 'phase7:WS-72', kind: 'phase7-workflow', title: 'Eval 沙箱运行时', domain: 'core', localCandidates: ['src/main/utils/aiRuntime/ide/eval'], evidencePaths: ['src/main/utils/aiRuntime/ide/eval/__tests__/jsKernelCore.test.ts', 'src/main/utils/aiRuntime/ide/eval/__tests__/evalService.test.ts'], status: 'partial', note: '首切片已交付：JS 内核/输出帽/预算；Python/tool bridge/审批待做' },
  { id: 'phase7:WS-73', kind: 'phase7-workflow', title: '浏览器引擎扩展', domain: 'browser', localCandidates: ['src/main/utils/aiRuntime/ide/browser/browserEngineCapabilityCore.ts', 'src/main/utils/aiRuntime/ide/browser/browserEngineSelectionCore.ts', 'src/main/utils/aiRuntime/ide/browser/browserEngineEnsureAdapter.ts'], evidencePaths: ['src/main/utils/aiRuntime/ide/browser/__tests__/browserEngineSelectionCore.test.ts', 'src/main/utils/aiRuntime/ide/browser/__tests__/browserEnsure.engine.test.ts'], residualId: 'R-WEBKIT-01', status: 'partial', note: '首切片已交付：引擎选择/回退；WebKit/Tern/坐标/生命周期待做' },
  { id: 'phase7:WS-74', kind: 'phase7-workflow', title: '专业工具', domain: 'special', localCandidates: [], evidencePaths: [], status: 'planned' },
  { id: 'phase7:WS-75', kind: 'phase7-workflow', title: 'Downloads/Launch/Subprocess', domain: 'cli', localCandidates: [], evidencePaths: [], status: 'planned' },
  { id: 'phase7:WS-76', kind: 'phase7-workflow', title: 'Graph/Stream/Live/Vibe/Widgets', domain: 'cli', localCandidates: [], evidencePaths: [], residualId: 'R-WS76-01', status: 'planned', note: '依赖 WS-71，本轮一并暂缓' },
  { id: 'phase7:WS-77', kind: 'phase7-workflow', title: 'AutoResearch/Predict/Tiny/Spotlight', domain: 'special', localCandidates: ['src/main/utils/aiRuntime/ide/spotlight'], evidencePaths: ['src/main/utils/aiRuntime/ide/spotlight/__tests__/spotlightRankCore.test.ts'], residualId: 'R-SPOTLIGHT-01', status: 'partial', note: '首切片已交付：Spotlight 本地排序；AutoResearch/Predict/Tiny 待做' },
  { id: 'phase7:WS-78', kind: 'phase7-workflow', title: 'OVNFS/工作区虚拟化', domain: 'core', localCandidates: [], evidencePaths: [], status: 'planned' },
  { id: 'phase7:WS-79', kind: 'phase7-workflow', title: '对等验收与收口', domain: 'core', localCandidates: [], evidencePaths: [], status: 'planned' },
];
