// 13 步升级冒烟：步骤清单（顺序即执行顺序）
import { startupStep } from './startup.mjs';
import { firstRoundStep, streamingStep, compactionStep, longSessionStep } from './chat.mjs';
import { searchStep, gitStep, settingsStep, terminalStep } from './workspace.mjs';
import { lspStep, relayStep, approvalStep } from './services.mjs';
import { exitStep } from './exit.mjs';

/** 13 步定义 */
export const STEPS = [
  startupStep,
  firstRoundStep,
  streamingStep,
  searchStep,
  gitStep,
  settingsStep,
  lspStep,
  terminalStep,
  relayStep,
  approvalStep,
  compactionStep,
  longSessionStep,
  exitStep,
];
