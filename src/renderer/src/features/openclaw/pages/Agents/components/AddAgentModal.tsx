/**
 * 添加 Agent 弹框组件
 * 支持配置名称和继承工作区设置
 */
import { useState, useCallback } from 'react';
import { LoadingOutlined } from '@ant-design/icons';
import { Modal } from '../../../../../components/Modal';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { Switch } from '../../../components/ui/switch';
import { useMessage } from '../../../../../hooks/useMessage';

/* 输入框样式类名 */
const inputClasses =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';

/* 标签样式类名 */
const labelClasses = 'text-[14px] text-foreground/80 font-bold';

/* 组件属性 */
interface AddAgentModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (
    name: string,
    options: { inheritWorkspace: boolean },
  ) => Promise<void>;
}

/* 添加 Agent 弹框组件 */
export function AddAgentModal({ open, onClose, onCreate }: AddAgentModalProps) {
  const { error } = useMessage();
  const [name, setName] = useState('');
  const [inheritWorkspace, setInheritWorkspace] = useState(false);
  const [saving, setSaving] = useState(false);

  /* 处理提交 */
  const handleSubmit = useCallback(async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onCreate(name.trim(), { inheritWorkspace });
    } catch (err) {
      error(`创建失败: ${String(err)}`);
      setSaving(false);
      return;
    }
    setSaving(false);
  }, [name, inheritWorkspace, onCreate, error]);

  /* 处理关闭 */
  const handleClose = useCallback(() => {
    setName('');
    setInheritWorkspace(false);
    onClose();
  }, [onClose]);

  return (
    <Modal
      open={open}
      title="创建 Agent"
      footer={
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={handleClose}
            className="h-9 text-[13px] font-medium rounded-full px-4 border-border bg-transparent hover:bg-muted shadow-none text-foreground/80 hover:text-foreground"
          >
            取消
          </Button>
          <Button
            onClick={() => void handleSubmit()}
            disabled={saving || !name.trim()}
            className="h-9 text-[13px] font-medium rounded-full px-4 shadow-none"
          >
            {saving ? (
              <>
                <LoadingOutlined
                  style={{ fontSize: 16 }}
                  className="mr-2 animate-spin"
                />
                创建中...
              </>
            ) : (
              '保存'
            )}
          </Button>
        </div>
      }
      onCancel={handleClose}
    >
      <div className="space-y-6 pt-4 p-6">
        {/* 名称输入 */}
        <div className="space-y-2.5">
          <Label htmlFor="agent-name" className={labelClasses}>
            名称
          </Label>
          <Input
            id="agent-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="输入 Agent 名称"
            className={inputClasses}
          />
        </div>

        {/* 继承工作区设置 */}
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <Label htmlFor="inherit-workspace" className={labelClasses}>
              继承工作区设置
            </Label>
            <p className="text-[13px] text-foreground/60">
              继承工作区的模型和渠道设置
            </p>
          </div>
          <Switch
            id="inherit-workspace"
            checked={inheritWorkspace}
            onCheckedChange={setInheritWorkspace}
          />
        </div>
      </div>
    </Modal>
  );
}
