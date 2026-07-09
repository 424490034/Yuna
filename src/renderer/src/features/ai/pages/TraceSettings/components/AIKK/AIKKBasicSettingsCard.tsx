import { Input } from '../../../../../openclaw/components/ui/input';
import { Label } from '../../../../../openclaw/components/ui/label';

/** 基本设置属性 */
type AIKKBasicSettingsCardProps = {
  /** AI 名称 */
  petName: string;
  /** 用户称呼 */
  userName: string;
  /** 设置 AI 名称 */
  onPetNameChange: (value: string) => void;
  /** 设置用户称呼 */
  onUserNameChange: (value: string) => void;
};

/** 基本设置卡片 */
export function AIKKBasicSettingsCard({
  petName,
  userName,
  onPetNameChange,
  onUserNameChange,
}: AIKKBasicSettingsCardProps) {
  return (
    <div className="space-y-6">
      <h3 className="text-xl font-serif text-foreground font-normal tracking-tight">
        基本设置
      </h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-2">
          <Label
            htmlFor="pet-name"
            className="text-[14px] font-medium text-foreground/80"
          >
            AI 名称
          </Label>
          <Input
            id="pet-name"
            value={petName}
            onChange={(event): void => onPetNameChange(event.target.value)}
            placeholder="请输入 AI 名称"
            className="h-10 rounded-xl bg-muted border-transparent text-[14px]"
          />
          <p className="text-[12px] text-muted-foreground">
            设置 AI 助手的显示名称
          </p>
        </div>

        <div className="space-y-2">
          <Label
            htmlFor="user-name"
            className="text-[14px] font-medium text-foreground/80"
          >
            用户称呼
          </Label>
          <Input
            id="user-name"
            value={userName}
            onChange={(event): void => onUserNameChange(event.target.value)}
            placeholder="请输入用户称呼"
            className="h-10 rounded-xl bg-muted border-transparent text-[14px]"
          />
          <p className="text-[12px] text-muted-foreground">
            设置 AI 对您的称呼方式
          </p>
        </div>
      </div>
    </div>
  );
}

export default AIKKBasicSettingsCard;
