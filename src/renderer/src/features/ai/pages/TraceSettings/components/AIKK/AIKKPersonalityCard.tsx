import { Label } from '../../../../../openclaw/components/ui/label';
import { Textarea } from '../../../../../openclaw/components/ui/textarea';
import type { PersonalityOption, PersonalityPreset } from '../../../../../../apis/ai/aiKK';

/** 性格预设的默认描述 */
const PERSONALITY_DEFAULT_DESCRIPTIONS: Record<PersonalityPreset, string> = {
  sweet: '温柔甜美，善解人意，像邻家小妹妹一样贴心',
  professional: '专业严谨，逻辑清晰，提供高质量的建议',
  funny: '幽默风趣，轻松愉快，让对话充满欢乐',
  cool: '酷帅有型，独立自主，展现个性魅力',
  custom: '自定义性格，打造独一无二的 AI 伙伴',
};

/** 默认性格选项 */
export const DEFAULT_PERSONALITY_OPTIONS: PersonalityOption[] = [
  {
    value: 'sweet',
    label: '甜妹',
    description: PERSONALITY_DEFAULT_DESCRIPTIONS.sweet,
  },
  {
    value: 'professional',
    label: '专业',
    description: PERSONALITY_DEFAULT_DESCRIPTIONS.professional,
  },
  {
    value: 'funny',
    label: '幽默',
    description: PERSONALITY_DEFAULT_DESCRIPTIONS.funny,
  },
  {
    value: 'cool',
    label: '酷帅',
    description: PERSONALITY_DEFAULT_DESCRIPTIONS.cool,
  },
  {
    value: 'custom',
    label: '自定义',
    description: PERSONALITY_DEFAULT_DESCRIPTIONS.custom,
  },
];

/** 性格预设的 emoji 映射 */
const PERSONALITY_EMOJI_MAP: Record<PersonalityPreset, string> = {
  sweet: '🍬',
  professional: '💼',
  funny: '😄',
  cool: '😎',
  custom: '✨',
};

/** 性格设置属性 */
type AIKKPersonalityCardProps = {
  /** 性格选项 */
  personalityOptions: PersonalityOption[];
  /** 选中预设 */
  selectedPreset: PersonalityPreset;
  /** 自定义描述 */
  customDescription: string;
  /** 设置预设 */
  onPresetChange: (value: PersonalityPreset) => void;
  /** 设置自定义描述 */
  onCustomDescriptionChange: (value: string) => void;
};

/** 性格设置卡片 */
export function AIKKPersonalityCard({
  personalityOptions,
  selectedPreset,
  customDescription,
  onPresetChange,
  onCustomDescriptionChange,
}: AIKKPersonalityCardProps) {
  return (
    <div className="space-y-6">
      <h3 className="text-xl font-serif text-foreground font-normal tracking-tight">
        性格设定
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {personalityOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={(): void => onPresetChange(option.value)}
            className={`p-4 rounded-xl border-2 text-left transition-all duration-200 ${
              selectedPreset === option.value
                ? 'border-primary bg-primary/5 shadow-md'
                : 'border-border bg-transparent hover:bg-muted/50 hover:border-border/80'
            }`}
          >
            <div className="flex items-center gap-2 mb-2">
              <span className="text-2xl">
                {PERSONALITY_EMOJI_MAP[option.value]}
              </span>
              <span
                className={`font-semibold text-[15px] ${
                  selectedPreset === option.value
                    ? 'text-primary'
                    : 'text-foreground'
                }`}
              >
                {option.label}
              </span>
            </div>
            <p className="text-[13px] text-muted-foreground leading-relaxed">
              {option.description}
            </p>
          </button>
        ))}
      </div>

      {selectedPreset === 'custom' && (
        <div className="space-y-2 pt-2">
          <Label
            htmlFor="custom-description"
            className="text-[14px] font-medium text-foreground/80"
          >
            自定义描述
          </Label>
          <Textarea
            id="custom-description"
            value={customDescription}
            onChange={(event): void => onCustomDescriptionChange(event.target.value)}
            placeholder="请详细描述您想要的 AI 性格特点..."
            className="rounded-xl bg-muted border-transparent text-[14px]"
          />
          <p className="text-[12px] text-muted-foreground">
            详细描述 AI 的性格特点、说话风格、行为习惯等
          </p>
        </div>
      )}
    </div>
  );
}

export default AIKKPersonalityCard;
