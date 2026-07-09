/**
 * 常用命令快捷入口组件
 * 提供常用 OpenClaw 命令的快捷按钮
 */
import { Button } from '../../../../../components/ui/button';
import { Card } from '../../../../../components/ui/card';
import type { QuickCommand } from '../../../../../types/cli-terminal';

/** 常用命令配置 */
const QUICK_COMMANDS: QuickCommand[] = [
  {
    label: '配置查看',
    command: 'config list',
    description: '查看当前配置',
  },
  {
    label: '环境诊断',
    command: 'doctor',
    description: '运行环境诊断',
  },
  {
    label: '渠道状态',
    command: 'channels status',
    description: '查看渠道连接状态',
  },
  {
    label: '帮助文档',
    command: '--help',
    description: '查看帮助信息',
  },
  {
    label: '版本信息',
    command: '--version',
    description: '查看版本号',
  },
  {
    label: 'Agent 列表',
    command: 'agents list',
    description: '查看所有 Agent',
  },
];

interface QuickCommandsProps {
  /** 命令点击回调 */
  onCommandClick?: (command: string) => void;
}

export function QuickCommands({ onCommandClick }: QuickCommandsProps) {
  return (
    <Card className="p-4">
      <h3 className="text-base font-medium mb-3 text-foreground">常用命令</h3>
      <div className="flex flex-wrap gap-2">
        {QUICK_COMMANDS.map((cmd) => (
          <Button
            key={cmd.command}
            variant="outline"
            size="sm"
            onClick={() => onCommandClick?.(cmd.command)}
            title={cmd.description}
            className="rounded-full h-8 px-4"
          >
            {cmd.label}
          </Button>
        ))}
      </div>
    </Card>
  );
}
