import { Input } from '../../../../../openclaw/components/ui/input';
import { Label } from '../../../../../openclaw/components/ui/label';
import { Select } from '../../../../../openclaw/components/ui/select';
import type {
  AIKKConfig,
  PersonalityOption,
  PersonalityPreset,
} from '../../../../../../apis/ai/aiKK';

/** 向导选项 */
type WizardOption = {
  /** 选项名称 */
  label: string;
  /** 选项值 */
  value: string;
};

/** 基础信息编辑器属性 */
type AIKKSetupWizardProfileEditorProps = {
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
};

/** aiKK 配置向导基础信息编辑器 */
export function AIKKSetupWizardProfileEditor({
  config,
  agentOptions,
  personalityOptions,
  onPetNameChange,
  onUserNameChange,
  onAgentIdChange,
  onPresetChange,
  onCustomDescriptionChange,
}: AIKKSetupWizardProfileEditorProps) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[13px]">
      <div className="space-y-2">
        <Label htmlFor="wizard-pet-name" className="text-[13px] text-foreground/80">
          AI 名称
        </Label>
        <Input
          id="wizard-pet-name"
          value={config.petName}
          onChange={(event): void => onPetNameChange(event.target.value)}
          placeholder="请输入 AI 名称"
          className="h-9 rounded-xl bg-muted border-transparent text-[13px]"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="wizard-user-name" className="text-[13px] text-foreground/80">
          用户称呼
        </Label>
        <Input
          id="wizard-user-name"
          value={config.userName}
          onChange={(event): void => onUserNameChange(event.target.value)}
          placeholder="请输入用户称呼"
          className="h-9 rounded-xl bg-muted border-transparent text-[13px]"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="wizard-personality" className="text-[13px] text-foreground/80">
          人格
        </Label>
        <Select
          id="wizard-personality"
          value={config.personality.preset}
          options={personalityOptions.map((option) => ({
            label: option.label,
            value: option.value,
          }))}
          onChange={(value: PersonalityPreset): void => onPresetChange(value)}
          className="w-full"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="wizard-agent" className="text-[13px] text-foreground/80">
          绑定 Agent
        </Label>
        <Select
          id="wizard-agent"
          value={config.agentId || undefined}
          options={agentOptions}
          onChange={(value: string): void => onAgentIdChange(value)}
          placeholder="使用默认 Agent"
          allowClear
          className="w-full"
        />
      </div>
      {config.personality.preset === 'custom' ? (
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="wizard-custom-description" className="text-[13px] text-foreground/80">
            自定义描述
          </Label>
          <Input
            id="wizard-custom-description"
            value={config.personality.customDescription ?? ''}
            onChange={(event): void => onCustomDescriptionChange(event.target.value)}
            placeholder="请描述 KK 的性格特点"
            className="h-9 rounded-xl bg-muted border-transparent text-[13px]"
          />
        </div>
      ) : null}
    </div>
  );
}

export default AIKKSetupWizardProfileEditor;
