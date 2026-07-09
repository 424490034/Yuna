/**
 * AIKK 精灵球人格配置组件
 * 用于配置 AI 助手的名称、称呼和性格等属性
 */
import { useState, useEffect, useCallback, useMemo } from 'react';
import { CompassOutlined, SaveOutlined } from '@ant-design/icons';
import { Button } from '../../../../../openclaw/components/ui/button';
import { Separator } from '../../../../../openclaw/components/ui/separator';
import { useMessage } from '../../../../../../hooks/useMessage';
import { useAgentList } from '../../../../../openclaw/apis/agent';
import { AIKKBasicSettingsCard } from './AIKKBasicSettingsCard';
import { AIKKOpenClawDeployCard } from './AIKKOpenClawDeployCard';
import { AIKKCommunicationTestCard } from './AIKKCommunicationTestCard';
import { AIKKDeployStatusCard } from './AIKKDeployStatusCard';
import { AIKKDesktopControlCard } from './AIKKDesktopControlCard';
import { AIKKDiagnosticsPanel } from './AIKKDiagnosticsPanel';
import { AIKKModelVoiceCard } from './AIKKModelVoiceCard';
import { AIKKSetupWizardDialog } from './AIKKSetupWizardDialog';
import {
  AIKKPersonalityCard,
  DEFAULT_PERSONALITY_OPTIONS,
} from './AIKKPersonalityCard';
import {
  useAIKKConfigGet,
  useAIKKConfigSet,
  useAIKKPersonalityOptions,
  useAIKKDeployCheck,
  useAIKKDeployExecute,
} from '../../../../../../apis/ai/aiKK';
import type {
  AIKKConfig,
  PersonalityPreset,
  DeployStatusResponse,
} from '../../../../../../apis/ai/aiKK';

export function AIKKSettings() {
  const { success, error } = useMessage();

  /** 获取配置的 hook */
  const [{ data: configData, loading: configLoading }, configGetFetch] = useAIKKConfigGet();

  /** 设置配置的 hook */
  const [, setConfig] = useAIKKConfigSet();

  /** 获取性格选项的 hook */
  const [{ data: personalityOptions }] = useAIKKPersonalityOptions();

  /** 检查部署状态的 hook */
  const [{ data: deployStatus }, checkDeploy] = useAIKKDeployCheck();

  /** 执行部署的 hook（参数在调用时传入） */
  const [, executeDeploy] = useAIKKDeployExecute();

  /** 本地状态 - AI 名称 */
  const [petName, setPetName] = useState<string>('');

  /** 本地状态 - 用户称呼 */
  const [userName, setUserName] = useState<string>('');

  /** 本地状态 - 当前选中的性格预设 */
  const [selectedPreset, setSelectedPreset] =
    useState<PersonalityPreset>('professional');

  /** 本地状态 - 自定义性格描述 */
  const [customDescription, setCustomDescription] = useState<string>('');

  /** 本地状态 - 绑定的 Agent ID */
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');

  /** 本地状态 - 是否启用 OpenClaw 部署（关闭则保存时不触发重新部署） */
  const [openClawDeployEnabled, setOpenClawDeployEnabled] =
    useState<boolean>(true);

  /** 本地状态 - 保存中标识 */
  const [saving, setSaving] = useState<boolean>(false);

  /** 向导弹框是否打开 */
  const [wizardOpen, setWizardOpen] = useState<boolean>(false);

  /** 是否已经处理首次向导 */
  const [wizardAutoHandled, setWizardAutoHandled] = useState<boolean>(false);

  /** 是否手动打开配置向导 */
  const [wizardManualOpen, setWizardManualOpen] = useState<boolean>(false);

  /** 获取 Agent 列表 */
  const [{ data: agentsData }] = useAgentList();

  /** 请求配置数据 */
  useEffect(() => {
    void configGetFetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Agent 下拉选项 */
  const agentOptions = useMemo(() => {
    const options: { label: string; value: string }[] = [];
    if (agentsData?.agents) {
      for (const agent of agentsData.agents) {
        options.push({
          label: `${agent.name} (${agent.id})`,
          value: agent.id,
        });
      }
    }
    return options;
  }, [agentsData]);

  /** 初始化加载配置数据 */
  useEffect(() => {
    if (configData && !configLoading) {
      setPetName(configData.petName || '');
      setUserName(configData.userName || '');
      setSelectedPreset(configData.personality?.preset || 'professional');
      setCustomDescription(configData.personality?.customDescription || '');
      setSelectedAgentId(configData.agentId || '');
    }
  }, [configData, configLoading]);

  /** 初始化检查部署状态 */
  useEffect(() => {
    void checkDeploy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 首次配置自动打开向导 */
  useEffect(() => {
    if (wizardAutoHandled || configLoading || !configData) {
      return;
    }
    setWizardAutoHandled(true);
    if (configData.setupComplete !== true) {
      setWizardOpen(true);
    }
  }, [configData, configLoading, wizardAutoHandled]);

  /** 处理保存配置（OpenClaw 部署开关开启时同步触发部署） */
  const handleSave = useCallback(async (): Promise<boolean> => {
    setSaving(true);
    try {
      const configToSave: AIKKConfig = {
        petName,
        userName,
        personality: {
          preset: selectedPreset,
          ...(selectedPreset === 'custom' && { customDescription }),
        },
        agentId: selectedAgentId,
      };
      await setConfig({ data: configToSave });

      /** OpenClaw 部署开关开启时，保存后同步触发部署 */
      if (openClawDeployEnabled) {
        success('配置已保存，正在部署...');
        await executeDeploy({ data: { force: true } });
        await checkDeploy();
        success('配置已保存并部署完成');
      } else {
        success('配置已保存（OpenClaw 部署已跳过）');
      }
      return true;
    } catch (err) {
      error(`保存失败: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    } finally {
      setSaving(false);
    }
  }, [
    petName,
    userName,
    selectedPreset,
    customDescription,
    selectedAgentId,
    openClawDeployEnabled,
    setConfig,
    executeDeploy,
    checkDeploy,
    success,
    error,
  ]);

  /** 打开配置向导 */
  const handleOpenWizard = useCallback(() => {
    setWizardManualOpen(true);
    setWizardOpen(true);
  }, []);

  /** 关闭配置向导 */
  const handleCloseWizard = useCallback(() => {
    setWizardOpen(false);
    setWizardManualOpen(false);
  }, []);

  /** 完成配置向导 */
  const handleWizardComplete = useCallback(() => {
    setWizardOpen(false);
    setWizardManualOpen(false);
    success('KK 配置向导已完成');
  }, [success]);

  /** 处理重新部署（OpenClaw 部署开关关闭时提示并跳过） */
  const handleRedeploy = useCallback(async () => {
    if (!openClawDeployEnabled) {
      error('OpenClaw 部署已关闭，请先开启开关再重新部署');
      return;
    }
    try {
      success('正在保存配置并重新部署...');
      const saved = await handleSave();
      if (!saved) {
        error('配置保存失败，已取消部署');
        return;
      }
      await checkDeploy();
      success('部署完成');
    } catch (err) {
      error(`部署失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [openClawDeployEnabled, handleSave, checkDeploy, success, error]);

  /** 使用 API 返回的性格选项，如果没有则使用默认选项 */
  const personalityOptionsList = useMemo(() => {
    if (personalityOptions && personalityOptions.length > 0) {
      return personalityOptions;
    }
    return DEFAULT_PERSONALITY_OPTIONS;
  }, [personalityOptions]);

  /** 部署状态信息 */
  const deployInfo: DeployStatusResponse | null = deployStatus || null;

  /** 向导配置快照 */
  const wizardConfig = useMemo<AIKKConfig>(() => ({
    ...(configData || {
      petName: '',
      userName: '',
      personality: { preset: selectedPreset },
      agentId: '',
    }),
    petName,
    userName,
    personality: {
      preset: selectedPreset,
      ...(selectedPreset === 'custom' && { customDescription }),
    },
    agentId: selectedAgentId,
  }), [configData, customDescription, petName, selectedAgentId, selectedPreset, userName]);

  /** 向导初始步骤 */
  const wizardInitialStep = useMemo(() => {
    if (wizardManualOpen) {
      return 'profile';
    }

    return configData?.wizardStep ?? 'profile';
  }, [configData?.wizardStep, wizardManualOpen]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-5 bg-muted/30">
        <div>
          <h3 className="text-xl font-serif text-foreground font-normal tracking-tight">
            KK 配置向导
          </h3>
          <p className="text-[13px] text-muted-foreground mt-1">
            首次配置会自动打开，也可以随时重新运行检查与引导流程
          </p>
        </div>
        <Button
          variant="outline"
          onClick={handleOpenWizard}
          className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
        >
          <CompassOutlined style={{ fontSize: 14, marginRight: 6 }} />
          打开配置向导
        </Button>
      </div>

      <AIKKSetupWizardDialog
        open={wizardOpen}
        config={wizardConfig}
        initialStep={wizardInitialStep}
        agentOptions={agentOptions}
        personalityOptions={personalityOptionsList}
        onPetNameChange={setPetName}
        onUserNameChange={setUserName}
        onAgentIdChange={setSelectedAgentId}
        onPresetChange={setSelectedPreset}
        onCustomDescriptionChange={setCustomDescription}
        onClose={handleCloseWizard}
        onSaveProfile={handleSave}
        onComplete={handleWizardComplete}
      />

      <AIKKBasicSettingsCard
        petName={petName}
        userName={userName}
        onPetNameChange={setPetName}
        onUserNameChange={setUserName}
      />

      <Separator className="bg-border" />

      <AIKKPersonalityCard
        personalityOptions={personalityOptionsList}
        selectedPreset={selectedPreset}
        customDescription={customDescription}
        onPresetChange={setSelectedPreset}
        onCustomDescriptionChange={setCustomDescription}
      />

      <Separator className="bg-border" />

      <AIKKOpenClawDeployCard
        enabled={openClawDeployEnabled}
        onEnabledChange={setOpenClawDeployEnabled}
        selectedAgentId={selectedAgentId}
        agentOptions={agentOptions}
        onAgentIdChange={setSelectedAgentId}
      />

      <Separator className="bg-border" />

      <AIKKDeployStatusCard
        deployInfo={deployInfo}
        onRedeploy={() => void handleRedeploy()}
      />

      <Separator className="bg-border" />

      <AIKKDesktopControlCard />

      <Separator className="bg-border" />

      <AIKKCommunicationTestCard />

      <Separator className="bg-border" />

      <AIKKModelVoiceCard />

      <Separator className="bg-border" />

      <AIKKDiagnosticsPanel />

      <Separator className="bg-border" />

      {/* 保存按钮 */}
      <div className="flex justify-end pt-4">
        <Button
          variant="default"
          onClick={(): void => void handleSave()}
          disabled={saving}
          className="rounded-xl h-10 px-6"
        >
          <SaveOutlined
            style={{ fontSize: 16, marginRight: 8 }}
            className={saving ? 'animate-spin' : ''}
          />
          {saving
            ? '保存中...'
            : openClawDeployEnabled
              ? '保存并部署'
              : '保存配置'}
        </Button>
      </div>
    </div>
  );
}

export default AIKKSettings;
