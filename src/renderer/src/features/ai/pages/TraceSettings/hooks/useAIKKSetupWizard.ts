import { useCallback, useMemo, useState } from 'react';
import {
  useAIKKCommunicationTest,
  useAIKKConfigSet,
  useAIKKDeployCheck,
  useAIKKDeployExecute,
  useAIKKDesktopOpen,
  useAIKKDesktopShow,
  useAIKKDesktopStatus,
  useAIKKModelCurrent,
  useAIKKModelList,
  useAIKKVoiceCheck,
  useAIKKVoiceConfigGet,
  useAIKKVoiceToggle,
} from '../../../../../apis/ai/aiKK';
import type {
  AIKKConfig,
  AIKKSetupWizardStep,
} from '../../../../../apis/ai/aiKK';
import {
  getAIKKSetupWizardStepByIndex,
  getAIKKSetupWizardStepIndex,
} from '../types/aikkSetupWizard';
import type { AIKKSetupWizardCheckResult } from '../types/aikkSetupWizard';

/** 向导属性 */
interface UseAIKKSetupWizardOptions {
  /** 初始步骤 */
  initialStep?: AIKKSetupWizardStep;
  /** 当前配置 */
  config: AIKKConfig;
  /** 保存当前配置 */
  onSaveProfile: () => Promise<boolean>;
  /** 完成回调 */
  onComplete: () => void;
}

/** 向导返回值 */
interface UseAIKKSetupWizardResult {
  /** 当前步骤 */
  currentStep: AIKKSetupWizardStep;
  /** 当前步骤序号 */
  currentStepIndex: number;
  /** 是否第一个步骤 */
  isFirstStep: boolean;
  /** 是否最后一个步骤 */
  isLastStep: boolean;
  /** 是否执行中 */
  loading: boolean;
  /** 检查结果 */
  results: Record<AIKKSetupWizardStep, AIKKSetupWizardCheckResult | null>;
  /** 跳转上一步 */
  goBack: () => Promise<void>;
  /** 跳转下一步 */
  goNext: () => Promise<void>;
  /** 保存指定步骤 */
  saveStep: (step: AIKKSetupWizardStep) => Promise<void>;
  /** 完成向导 */
  completeWizard: () => Promise<void>;
  /** 执行当前步骤检查 */
  runCurrentStepCheck: () => Promise<void>;
}

/** 默认检查结果 */
const DEFAULT_RESULTS: Record<AIKKSetupWizardStep, AIKKSetupWizardCheckResult | null> = {
  profile: null,
  deploy: null,
  gateway: null,
  model: null,
  voice: null,
  display: null,
  done: null,
};

/** 构建检查结果 */
const createResult = (
  status: AIKKSetupWizardCheckResult['status'],
  title: string,
  description: string,
  detail?: string,
): AIKKSetupWizardCheckResult => ({
  status,
  title,
  description,
  detail,
});

/** aiKK 配置向导状态 */
export const useAIKKSetupWizard = ({
  initialStep = 'profile',
  config,
  onSaveProfile,
  onComplete,
}: UseAIKKSetupWizardOptions): UseAIKKSetupWizardResult => {
  /** 当前步骤 */
  const [currentStep, setCurrentStep] = useState<AIKKSetupWizardStep>(initialStep);

  /** 检查结果 */
  const [results, setResults] = useState<Record<AIKKSetupWizardStep, AIKKSetupWizardCheckResult | null>>(DEFAULT_RESULTS);

  /** 本地执行中 */
  const [localLoading, setLocalLoading] = useState(false);

  /** 配置保存请求 */
  const [{ loading: configLoading }, saveConfig] = useAIKKConfigSet();

  /** 部署检查请求 */
  const [{ loading: deployCheckLoading }, checkDeploy] = useAIKKDeployCheck();

  /** 部署执行请求 */
  const [{ loading: deployExecuteLoading }, executeDeploy] = useAIKKDeployExecute();

  /** 通信测试请求 */
  const [{ loading: gatewayLoading }, testCommunication] = useAIKKCommunicationTest();

  /** 当前模型请求 */
  const [{ loading: modelCurrentLoading }, queryCurrentModel] = useAIKKModelCurrent(true);

  /** 模型列表请求 */
  const [{ loading: modelListLoading }, queryModelList] = useAIKKModelList(true);

  /** 语音检查请求 */
  const [{ loading: voiceCheckLoading }, checkVoice] = useAIKKVoiceCheck();

  /** 语音配置请求 */
  const [{ loading: voiceConfigLoading }, queryVoiceConfig] = useAIKKVoiceConfigGet(true);

  /** 语音切换请求 */
  const [{ loading: voiceToggleLoading }, toggleVoice] = useAIKKVoiceToggle();

  /** 桌面状态请求 */
  const [{ loading: desktopStatusLoading }, queryDesktopStatus] = useAIKKDesktopStatus(true);

  /** 桌面开启请求 */
  const [{ loading: desktopOpenLoading }, openDesktop] = useAIKKDesktopOpen();

  /** 桌面显示请求 */
  const [{ loading: desktopShowLoading }, showDesktop] = useAIKKDesktopShow();

  /** 当前步骤序号 */
  const currentStepIndex = useMemo(
    () => getAIKKSetupWizardStepIndex(currentStep),
    [currentStep],
  );

  /** 是否执行中 */
  const loading = useMemo(
    () => localLoading
      || configLoading
      || deployCheckLoading
      || deployExecuteLoading
      || gatewayLoading
      || modelCurrentLoading
      || modelListLoading
      || voiceCheckLoading
      || voiceConfigLoading
      || voiceToggleLoading
      || desktopStatusLoading
      || desktopOpenLoading
      || desktopShowLoading,
    [
      configLoading,
      deployCheckLoading,
      deployExecuteLoading,
      desktopOpenLoading,
      desktopShowLoading,
      desktopStatusLoading,
      gatewayLoading,
      localLoading,
      modelCurrentLoading,
      modelListLoading,
      voiceCheckLoading,
      voiceConfigLoading,
      voiceToggleLoading,
    ],
  );

  /** 是否第一个步骤 */
  const isFirstStep = currentStepIndex === 0;

  /** 是否最后一个步骤 */
  const isLastStep = currentStep === 'done';

  /** 更新检查结果 */
  const updateResult = useCallback((step: AIKKSetupWizardStep, result: AIKKSetupWizardCheckResult) => {
    setResults((current) => ({ ...current, [step]: result }));
  }, []);

  /** 保存指定步骤 */
  const saveStep = useCallback(async (step: AIKKSetupWizardStep) => {
    await saveConfig({ data: { wizardStep: step } });
  }, [saveConfig]);

  /** 切换步骤 */
  const setStepAndSave = useCallback(async (step: AIKKSetupWizardStep) => {
    setCurrentStep(step);
    await saveStep(step);
  }, [saveStep]);

  /** 检查基础信息 */
  const runProfileCheck = useCallback(async () => {
    setLocalLoading(true);
    try {
      const saved = await onSaveProfile();
      updateResult('profile', saved
        ? createResult('success', '基础信息已保存', `${config.petName || 'KK'} 将称呼您为 ${config.userName || '主人'}`)
        : createResult('error', '基础信息保存失败', '请检查名称、称呼、人格与 Agent 绑定'));
    } finally {
      setLocalLoading(false);
    }
  }, [config.petName, config.userName, onSaveProfile, updateResult]);

  /** 检查部署状态（始终强制部署，确保用户在 profile 步骤修改的性格被写入） */
  const runDeployCheck = useCallback(async () => {
    const deployResponse = await executeDeploy({ data: { force: true } });
    if (deployResponse?.data?.success) {
      await checkDeploy();
      updateResult('deploy', createResult('success', '部署已完成', `已写入 ${deployResponse.data.writtenFiles.length} 个文件`));
      return;
    }
    updateResult('deploy', createResult('error', '部署失败', deployResponse?.data?.error ?? '请检查工作目录权限'));
  }, [checkDeploy, executeDeploy, updateResult]);

  /** 检查通信链路 */
  const runGatewayTest = useCallback(async () => {
    const response = await testCommunication({ data: { message: '你好 KK，请回复一条配置向导测试消息' } });
    const responseData = response?.data;
    if (responseData?.success && responseData.data?.reply) {
      updateResult('gateway', createResult('success', '通信链路可用', responseData.data.reply, `耗时 ${responseData.data.elapsedMs} ms`));
      return;
    }
    const errorMessage = responseData?.success === false
      ? responseData.error
      : responseData?.data?.gateway.error;
    updateResult('gateway', createResult('error', '通信链路不可用', errorMessage ?? '请检查 Gateway 与 Agent'));
  }, [testCommunication, updateResult]);

  /** 检查模型配置 */
  const runModelCheck = useCallback(async () => {
    const [currentResponse, listResponse] = await Promise.all([
      queryCurrentModel(),
      queryModelList(),
    ]);
    const currentModel = currentResponse?.data?.model;
    const models = listResponse?.data?.models ?? [];
    if (currentModel) {
      updateResult('model', createResult('success', '模型配置可用', currentModel.shortName || currentModel.id, `可选模型 ${models.length} 个`));
      return;
    }
    updateResult('model', createResult('warning', '未获取当前模型', currentResponse?.data?.error ?? '请在模型与语音卡片中选择模型'));
  }, [queryCurrentModel, queryModelList, updateResult]);

  /** 检查语音配置 */
  const runVoiceCheck = useCallback(async () => {
    const [checkResponse, configResponse] = await Promise.all([
      checkVoice(),
      queryVoiceConfig(),
    ]);
    const checkResult = checkResponse?.data;
    const voiceConfig = configResponse?.data;
    if (voiceConfig && !voiceConfig.enabled) {
      await toggleVoice({ data: { enabled: true } });
    }
    if (checkResult?.recommended !== 'none') {
      updateResult('voice', createResult('success', '语音配置可用', checkResult.recommendedReason));
      return;
    }
    updateResult('voice', createResult('warning', '语音依赖未完整', checkResult?.recommendedReason ?? '可稍后配置语音引擎'));
  }, [checkVoice, queryVoiceConfig, toggleVoice, updateResult]);

  /** 检查桌面显示 */
  const runDisplayCheck = useCallback(async () => {
    const statusResponse = await queryDesktopStatus();
    if (statusResponse?.data?.success && statusResponse.data.data.isVisible) {
      updateResult('display', createResult('success', '桌面助手已显示', 'KK 已经出现在桌面'));
      return;
    }
    const openResponse = await openDesktop();
    if (openResponse?.data?.success) {
      await showDesktop();
      updateResult('display', createResult('success', '桌面助手已开启', '已尝试显示 KK 桌面助手'));
      return;
    }
    const errorMessage = openResponse?.data?.success === false
      ? openResponse.data.error
      : '请稍后在设置页手动开启';
    updateResult('display', createResult('error', '桌面助手开启失败', errorMessage));
  }, [openDesktop, queryDesktopStatus, showDesktop, updateResult]);

  /** 执行当前步骤检查 */
  const runCurrentStepCheck = useCallback(async () => {
    if (currentStep === 'profile') {
      await runProfileCheck();
      return;
    }
    if (currentStep === 'deploy') {
      await runDeployCheck();
      return;
    }
    if (currentStep === 'gateway') {
      await runGatewayTest();
      return;
    }
    if (currentStep === 'model') {
      await runModelCheck();
      return;
    }
    if (currentStep === 'voice') {
      await runVoiceCheck();
      return;
    }
    if (currentStep === 'display') {
      await runDisplayCheck();
    }
  }, [
    currentStep,
    runDeployCheck,
    runDisplayCheck,
    runGatewayTest,
    runModelCheck,
    runProfileCheck,
    runVoiceCheck,
  ]);

  /** 跳转上一步 */
  const goBack = useCallback(async () => {
    const previousStep = getAIKKSetupWizardStepByIndex(currentStepIndex - 1);
    await setStepAndSave(previousStep);
  }, [currentStepIndex, setStepAndSave]);

  /** 跳转下一步 */
  const goNext = useCallback(async () => {
    const nextStep = getAIKKSetupWizardStepByIndex(currentStepIndex + 1);
    await setStepAndSave(nextStep);
  }, [currentStepIndex, setStepAndSave]);

  /** 完成向导 */
  const completeWizard = useCallback(async () => {
    await saveConfig({ data: { setupComplete: true, wizardStep: 'done' } });
    updateResult('done', createResult('success', '配置向导已完成', '后续可从 aiKK 设置页重新打开向导'));
    onComplete();
  }, [onComplete, saveConfig, updateResult]);

  return {
    currentStep,
    currentStepIndex,
    isFirstStep,
    isLastStep,
    loading,
    results,
    goBack,
    goNext,
    saveStep,
    completeWizard,
    runCurrentStepCheck,
  };
};
