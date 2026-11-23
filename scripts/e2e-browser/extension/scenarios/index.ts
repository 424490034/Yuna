// info 浏览器扩展 E2E 场景清单
import type { ScenarioDefinition } from '../types';
import { pairDownloadScenario } from './pairDownload';
import { restartReconnectScenario } from './restartReconnect';
import { revokeRepairScenario } from './revokeRepair';
import { dualProfileScenario } from './dualProfile';
import { tabLifecycleScenario } from './tabLifecycle';

// info 场景按顺序执行（含 Firefox 复用）
export const browserScenarios: ScenarioDefinition[] = [
  pairDownloadScenario,
  tabLifecycleScenario,
  restartReconnectScenario,
  revokeRepairScenario,
  dualProfileScenario,
];
