// info 版本状态卡 Props 类型定义（主卡 + gateway 卡，从组件本体拆出保证单文件行数达标）
import type { VersionStatus } from '../../../hooks/codeCli/types';

// info 版本状态卡接口
export interface VersionStatusCardProps {
  // info 工具 ID
  toolId: string;
  // info 工具名称
  toolName: string;
  // info 版本状态
  status: VersionStatus;
  // info 安装回调
  onInstall?: () => void;
  // info 升级回调（携带目标版本；未指定时后端按 latest 升级）
  onUpgrade?: (targetVersion?: string) => void;
  // info 卸载回调
  onRemove?: () => void;
  // info 启动回调
  onLaunch?: () => void;
  // info 停止回调
  onStop?: () => void;
  // info 打开 Web UI 回调（DSH 运行态展示；若无则不渲染该按钮）
  onOpenWebUi?: () => void;
  // info 是否安装中
  isInstalling?: boolean;
  // info 是否升级中
  isUpgrading?: boolean;
  // info 是否可启动（未选择模型时不可启动）
  canLaunch?: boolean;
  // info 是否启动中
  launching?: boolean;
  // info 是否运行中
  running?: boolean;
  // info 是否停止中
  stopping?: boolean;
  // info 启动按钮禁用提示
  launchDisabledHint?: string;
  // info 最近一次安装/升级错误信息
  installError?: string;
  // info 查看错误详情回调（打开 BinaryInstallErrorDialog）
  onShowError?: () => void;
  // info gateway 模式（OpenClaw 工具：不走安装/版本链路，渲染启停 + 仪表盘）
  gatewayMode?: boolean;
  // info gateway 运行中
  gatewayRunning?: boolean;
  // info gateway 忙碌（启动/停止中）
  gatewayBusy?: boolean;
  // info 打开仪表盘回调
  onOpenDashboard?: () => void;
}

// info gateway 版本状态卡接口
export interface GatewayCardProps {
  // info 工具 ID
  toolId: string;
  // info 工具名称
  toolName: string;
  // info 启动回调
  onLaunch?: () => void;
  // info 停止回调
  onStop?: () => void;
  // info gateway 运行中
  gatewayRunning?: boolean;
  // info gateway 忙碌（启动/停止中）
  gatewayBusy?: boolean;
  // info 打开仪表盘回调
  onOpenDashboard?: () => void;
}
