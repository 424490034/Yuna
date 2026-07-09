/**
 * Agent 设置抽屉相关常量定义
 */
import {
  SettingOutlined,
  UserOutlined,
  TeamOutlined,
  MessageOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  ControlOutlined,
} from '@ant-design/icons';
import type { SettingTabKey } from './types';

/* Tab 配置项 */
export interface SettingTabConfig {
  key: SettingTabKey;
  label: string;
  icon: React.ReactNode;
  color: string;
}

/* Tab 配置列表 */
export const SETTING_TABS: SettingTabConfig[] = [
  {
    key: 'basic',
    label: '基本信息',
    icon: <SettingOutlined style={{ fontSize: 14 }} />,
    color: 'hsl(var(--foreground))',
  },
  {
    key: 'identity',
    label: '身份',
    icon: <UserOutlined style={{ fontSize: 14 }} />,
    color: 'hsl(263, 70%, 50%)',
  },
  {
    key: 'subagents',
    label: '子智能体',
    icon: <TeamOutlined style={{ fontSize: 14 }} />,
    color: 'hsl(160, 84%, 39%)',
  },
  {
    key: 'groupChat',
    label: '群聊',
    icon: <MessageOutlined style={{ fontSize: 14 }} />,
    color: 'hsl(38, 92%, 50%)',
  },
  {
    key: 'skills',
    label: '技能',
    icon: <ThunderboltOutlined style={{ fontSize: 14 }} />,
    color: 'hsl(217, 91%, 60%)',
  },
  {
    key: 'tools',
    label: '工具',
    icon: <ToolOutlined style={{ fontSize: 14 }} />,
    color: 'hsl(142, 76%, 36%)',
  },
  {
    key: 'advanced',
    label: '高级',
    icon: <ControlOutlined style={{ fontSize: 14 }} />,
    color: 'hsl(262, 83%, 58%)',
  },
];

/* 输入框样式类名 */
export const INPUT_CLASSES =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';

/* 标签样式类名 */
export const LABEL_CLASSES = 'text-[14px] text-foreground/80 font-bold';
