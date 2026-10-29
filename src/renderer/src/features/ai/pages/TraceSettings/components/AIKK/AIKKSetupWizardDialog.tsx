import { CheckOutlined, LeftOutlined, RightOutlined, ToolOutlined } from '@ant-design/icons';
import { Modal } from '../../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../../utils/windowContainer';
import { Badge } from '../../../../../openclaw/components/ui/badge';
import { Button } from '../../../../../openclaw/components/ui/button';
import type {
  AIKKConfig,
  AIKKSetupWizardStep,
  PersonalityOption,
  PersonalityPreset,
} from '../../../../../../apis/ai/aiKK';
import { useAIKKSetupWizard } from '../../hooks/useAIKKSetupWizard';
import { AIKKSetupWizardStepEditor } from './AIKKSetupWizardStepEditor';
import {
  AIKK_SETUP_WIZARD_STEPS,
  getAIKKSetupWizardStepIndex,
} from '../../types/aikkSetupWizard';
import type { AIKKSetupWizardCheckResult } from '../../types/aikkSetupWizard';

/** 状态徽章类型 */
type StatusBadgeVariant = 'success' | 'warning' | 'destructive' | 'secondary';

/** 向导弹框属性 */
interface AIKKSetupWizardDialogProps {
  /** 是否打开 */
  open: boolean;
  /** 当前配置 */
  config: AIKKConfig;
  /** 初始步骤 */
  initialStep?: AIKKSetupWizardStep;
  /** Agent 选项 */
  agentOptions: Array<{ label: string; value: string }>;
  /** 性格选项 */
  personalityOptions: PersonalityOption[];
  /** 设置 AI 名称 */
  onPetNameChange: (value: string) => void;
  /** 设置用户称呼 */
  onUserNameChange: (value: string) => void;
  /** 设置 Agent ID */
  onAgentIdChange: (value: string) => void;
  /** 设置性格预设 */
  onPresetChange: (value: PersonalityPreset) => void;
  /** 设置自定义性格 */
  onCustomDescriptionChange: (value: string) => void;
  /** 关闭弹框 */
  onClose: () => void;
  /** 保存基础配置 */
  onSaveProfile: () => Promise<boolean>;
  /** 完成向导 */
  onComplete: () => void;
}

/** 获取结果徽章 */
const getResultVariant = (result: AIKKSetupWizardCheckResult | null): StatusBadgeVariant => {
  if (!result) {
    return 'secondary';
  }
  if (result.status === 'success') {
    return 'success';
  }
  if (result.status === 'warning') {
    return 'warning';
  }
  if (result.status === 'error') {
    return 'destructive';
  }
  return 'secondary';
};

/** 获取结果文案 */
const getResultText = (result: AIKKSetupWizardCheckResult | null): string => {
  if (!result) {
    return '等待检查';
  }
  return result.title;
};

/** 获取步骤徽章 */
const getStepVariant = (
  step: AIKKSetupWizardStep,
  currentStep: AIKKSetupWizardStep,
): StatusBadgeVariant => {
  const stepIndex = getAIKKSetupWizardStepIndex(step);
  const currentIndex = getAIKKSetupWizardStepIndex(currentStep);
  if (stepIndex < currentIndex) {
    return 'success';
  }
  if (stepIndex === currentIndex) {
    return 'warning';
  }
  return 'secondary';
};

/** 渲染结果详情 */
const ResultCard = ({ result }: { result: AIKKSetupWizardCheckResult | null }) => (
  <div className="rounded-lg border border-border/70 bg-background/60 p-4 space-y-2">
    <div className="flex items-center justify-between gap-3">
      <span className="text-[13px] font-medium text-foreground/80">检查结果</span>
      <Badge variant={getResultVariant(result)}>{getResultText(result)}</Badge>
    </div>
    <p className="text-[13px] text-muted-foreground leading-relaxed">
      {result?.description ?? '点击“执行检查”后展示当前步骤的真实检查结果。'}
    </p>
    {result?.detail ? (
      <div className="rounded-md border border-border/60 bg-muted/30 p-3 text-[12px] text-foreground/75 break-all">
        {result.detail}
      </div>
    ) : null}
  </div>
);

/** 获取步骤说明 */
const getStepGuide = (step: AIKKSetupWizardStep): string => {
  if (step === 'profile') {
    return '确认并修改基础信息，本步骤会保存当前 aiKK 配置。';
  }
  if (step === 'deploy') {
    return '如需修改部署内容，请先调整基础信息，再执行检查生成最新文件。';
  }
  if (step === 'gateway') {
    return '可修改通信测试使用的 Agent，然后发送真实测试消息验证链路。';
  }
  if (step === 'model') {
    return '可在本步骤选择并切换 KK 使用的模型。';
  }
  if (step === 'voice') {
    return '可在本步骤修改语音播报开关，再检查 TTS 依赖。';
  }
  if (step === 'display') {
    return '可在本步骤开启或显示 KK 桌面助手窗口。';
  }
  return '确认所有关键步骤已经完成，点击完成后后续不再自动弹出向导。';
};

/** aiKK 首次配置向导弹框 */
export function AIKKSetupWizardDialog({
  open,
  config,
  initialStep,
  agentOptions,
  personalityOptions,
  onPetNameChange,
  onUserNameChange,
  onAgentIdChange,
  onPresetChange,
  onCustomDescriptionChange,
  onClose,
  onSaveProfile,
  onComplete,
}: AIKKSetupWizardDialogProps) {
  /** 向导状态 */
  const wizard = useAIKKSetupWizard({
    initialStep,
    config,
    onSaveProfile,
    onComplete,
  });

  /** 当前结果 */
  const currentResult = wizard.results[wizard.currentStep];

  /** 当前步骤信息 */
  const currentStepMeta = AIKK_SETUP_WIZARD_STEPS[wizard.currentStepIndex];

  return (
    <Modal open={open} title="KK 首次配置向导" footer={null} width={860} onCancel={onClose} destroyOnHidden getContainer={() => getAiWindowContainer()}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          {AIKK_SETUP_WIZARD_STEPS.map((step, index) => (
            <div key={step.id} className="flex items-center gap-2">
              <Badge variant={getStepVariant(step.id, wizard.currentStep)}>
                {index + 1}. {step.title}
              </Badge>
              {index < AIKK_SETUP_WIZARD_STEPS.length - 1 ? (
                <span className="text-muted-foreground/50">/</span>
              ) : null}
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-border p-5 bg-muted/30 space-y-4">
          <div className="space-y-1">
            <h3 className="text-xl font-serif text-foreground font-normal tracking-tight">
              {currentStepMeta.title}
            </h3>
            <p className="text-[13px] text-muted-foreground leading-relaxed">
              {currentStepMeta.description}
            </p>
          </div>

          <div className="rounded-lg border border-border/70 bg-background/60 p-4 text-[13px] text-foreground/80 leading-relaxed">
            {getStepGuide(wizard.currentStep)}
          </div>

          {wizard.currentStep !== 'done' ? (
            <AIKKSetupWizardStepEditor
              step={wizard.currentStep}
              config={config}
              agentOptions={agentOptions}
              personalityOptions={personalityOptions}
              onPetNameChange={onPetNameChange}
              onUserNameChange={onUserNameChange}
              onAgentIdChange={onAgentIdChange}
              onPresetChange={onPresetChange}
              onCustomDescriptionChange={onCustomDescriptionChange}
            />
          ) : null}

          {wizard.currentStep !== 'done' ? <ResultCard result={currentResult} /> : (
            <div className="rounded-lg border border-border/70 bg-background/60 p-4 space-y-3">
              <div className="flex items-center gap-2 text-[14px] text-foreground/85">
                <CheckOutlined />
                <span>配置检查已完成</span>
              </div>
              <p className="text-[13px] text-muted-foreground leading-relaxed">
                完成后将写入 setupComplete，后续进入 aiKK 设置页不会自动弹出向导，仍可通过按钮手动打开。
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="outline"
            onClick={(): void => void wizard.goBack()}
            disabled={wizard.isFirstStep || wizard.loading}
            className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
          >
            <LeftOutlined style={{ fontSize: 14, marginRight: 6 }} />
            上一步
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            {wizard.currentStep !== 'done' ? (
              <Button
                variant="outline"
                onClick={(): void => void wizard.runCurrentStepCheck()}
                disabled={wizard.loading}
                className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
              >
                <ToolOutlined style={{ fontSize: 14, marginRight: 6 }} />
                {wizard.loading ? '检查中' : '执行检查'}
              </Button>
            ) : null}
            {wizard.currentStep === 'done' ? (
              <Button
                variant="default"
                onClick={(): void => void wizard.completeWizard()}
                disabled={wizard.loading}
                className="rounded-xl h-9 px-4"
              >
                <CheckOutlined style={{ fontSize: 14, marginRight: 6 }} />
                完成向导
              </Button>
            ) : (
              <Button
                variant="default"
                onClick={(): void => void wizard.goNext()}
                disabled={wizard.loading}
                className="rounded-xl h-9 px-4"
              >
                下一步
                <RightOutlined style={{ fontSize: 14, marginLeft: 6 }} />
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default AIKKSetupWizardDialog;
