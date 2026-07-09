import type { AIKKSetupWizardStep } from '../../../../../apis/ai/aiKK';

/** 向导检查状态 */
export type AIKKSetupWizardCheckStatus = 'idle' | 'checking' | 'success' | 'warning' | 'error';

/** 向导步骤信息 */
export interface AIKKSetupWizardStepMeta {
  /** 步骤标识 */
  id: AIKKSetupWizardStep;
  /** 步骤标题 */
  title: string;
  /** 步骤说明 */
  description: string;
}

/** 向导检查结果 */
export interface AIKKSetupWizardCheckResult {
  /** 检查状态 */
  status: AIKKSetupWizardCheckStatus;
  /** 检查标题 */
  title: string;
  /** 检查描述 */
  description: string;
  /** 检查详情 */
  detail?: string;
}

/** 向导步骤列表 */
export const AIKK_SETUP_WIZARD_STEPS: AIKKSetupWizardStepMeta[] = [
  {
    id: 'profile',
    title: '基础信息',
    description: '确认 KK 名称、用户称呼、人格与 Agent 绑定',
  },
  {
    id: 'deploy',
    title: '部署检查',
    description: '检查并生成 KK 所需的人设与桥接文件',
  },
  {
    id: 'gateway',
    title: '通信链路',
    description: '验证 Gateway、Agent、队列与回复链路',
  },
  {
    id: 'model',
    title: '模型配置',
    description: '确认当前模型与可用模型列表',
  },
  {
    id: 'voice',
    title: '语音配置',
    description: '检查 TTS 依赖并确认语音播报开关',
  },
  {
    id: 'display',
    title: '桌面显示',
    description: '检查并开启 KK 桌面助手窗口',
  },
  {
    id: 'done',
    title: '完成',
    description: '保存向导完成状态并开始使用 KK',
  },
];

/** 获取步骤序号 */
export const getAIKKSetupWizardStepIndex = (step: AIKKSetupWizardStep): number => {
  const index = AIKK_SETUP_WIZARD_STEPS.findIndex((item) => item.id === step);
  return index >= 0 ? index : 0;
};

/** 获取指定序号步骤 */
export const getAIKKSetupWizardStepByIndex = (index: number): AIKKSetupWizardStep => {
  const safeIndex = Math.min(Math.max(index, 0), AIKK_SETUP_WIZARD_STEPS.length - 1);
  return AIKK_SETUP_WIZARD_STEPS[safeIndex].id;
};
