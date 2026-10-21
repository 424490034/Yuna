// info 编码 CLI 面板公共类型定义
// info 工具元信息/选项/操作态/版本状态（Sidebar 与 ContentPanel 共用）
import type { ComponentType } from 'react';
import type { BinaryApplication } from '../../../../../../../../shared/types/binary';

// info 工具元信息（Sidebar / ContentPanel 展示用；id 支持自定义工具名）
export interface CodeToolMeta {
  id: string;
  label: string;
  icon: ComponentType | null | undefined;
}

// info 工具选项（CLI_TOOLS 元素，label 为中文展示文案；value 支持自定义工具名）
export interface CliToolOption {
  value: string;
  label: string;
  icon: ComponentType;
}

// info 工具安装/升级操作状态（提供即时 UI 反馈）
export interface CliToolOperation {
  action: 'install' | 'upgrade' | 'remove';
  status: 'installing' | 'updating' | 'failed';
  error?: string;
}

// info 工具版本状态（由 useCliVersionStatuses 聚合）
export interface VersionStatus {
  installed: boolean;
  // info 是否为系统 PATH 已有安装（面板识别但不受托管：不升级/不卸载）
  isSystemInstalled?: boolean;
  // info 原始安装状态（供卡片渲染 error/updating 等分支）
  installStatus?: string;
  // info 安装失败错误消息（后端持久化）
  installError?: string;
  current: string | null;
  latest: string | null;
  // info 最新版本未知（已安装托管但 registry 查询失败/无数据，区别于「已是最新」）
  latestUnknown?: boolean;
  canUpgrade: boolean;
  operation?: CliToolOperation;
  // info 应用事实（实时观察：applied/absent/broken/unknown，安装残留检测）
  applicationFact?: BinaryApplication;
  // info 卸载阻断原因（依赖命中说明；存在时卸载按钮禁用）
  uninstallBlockReason?: string;
}
