import { Label } from '../../../../../openclaw/components/ui/label';
import { Select } from '../../../../../openclaw/components/ui/select';
import type {
  AIKKConfig,
  AIKKSetupWizardStep,
  PersonalityOption,
  PersonalityPreset,
} from '../../../../../../apis/ai/aiKK';
import { AIKKSetupWizardDeployEditor } from './AIKKSetupWizardDeployEditor';
import { AIKKSetupWizardDesktopEditor } from './AIKKSetupWizardDesktopEditor';
import { AIKKSetupWizardModelVoiceEditor } from './AIKKSetupWizardModelVoiceEditor';
import { AIKKSetupWizardProfileEditor } from './AIKKSetupWizardProfileEditor';

/** 向导选项 */
type WizardOption = {
  /** 选项名称 */
  label: string;
  /** 选项值 */
  value: string;
};

/** 步骤编辑器属性 */
interface AIKKSetupWizardStepEditorProps {
  /** 当前步骤 */
  step: AIKKSetupWizardStep;
  /** 当前配置 */
  config: AIKKConfig;
  /** Agent 选项 */
  agentOptions: WizardOption[];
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
}

/** aiKK 配置向导步骤编辑器 */
export function AIKKSetupWizardStepEditor({
  step,
  config,
  agentOptions,
  personalityOptions,
  onPetNameChange,
  onUserNameChange,
  onAgentIdChange,
  onPresetChange,
  onCustomDescriptionChange,
}: AIKKSetupWizardStepEditorProps) {
  if (step === 'profile') {
    return (
      <AIKKSetupWizardProfileEditor
        config={config}
        agentOptions={agentOptions}
        personalityOptions={personalityOptions}
        onPetNameChange={onPetNameChange}
        onUserNameChange={onUserNameChange}
        onAgentIdChange={onAgentIdChange}
        onPresetChange={onPresetChange}
        onCustomDescriptionChange={onCustomDescriptionChange}
      />
    );
  }

  if (step === 'deploy') {
    return <AIKKSetupWizardDeployEditor config={config} />;
  }

  if (step === 'gateway') {
    return (
      <div className="space-y-2">
        <Label htmlFor="wizard-gateway-agent" className="text-[13px] text-foreground/80">
          测试使用的 Agent
        </Label>
        <Select
          id="wizard-gateway-agent"
          value={config.agentId || undefined}
          options={agentOptions}
          onChange={(value: string): void => onAgentIdChange(value)}
          placeholder="使用默认 Agent"
          allowClear
          className="w-full"
        />
      </div>
    );
  }

  if (step === 'model' || step === 'voice') {
    return <AIKKSetupWizardModelVoiceEditor step={step} />;
  }

  if (step === 'display') {
    return <AIKKSetupWizardDesktopEditor />;
  }

  return null;
}

export default AIKKSetupWizardStepEditor;
