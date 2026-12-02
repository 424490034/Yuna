// info 编码 CLI 设置面板按域 store 的类型定义（切片 + 稳定 actions）
// info 目标：已挂载工具面板只订阅自身切片，全局状态更新不触发整面板重渲染
import type {
  CodeCliConfigs,
  CodeCliToolState,
  TerminalInfo,
} from '../../../../../../../../../shared/types/codeCli';
import type { CustomToolDefinition } from '../../../../../../../../../shared/types/binary';
import type { ProviderAccount } from '../../../types/codeCli';
import type { CliToolOption, VersionStatus } from '../types';
import type { CodeCliModelMeta } from '../useConfigMetadata';
import type { ProviderMetaResolver } from '../panel/useCliPanelPure';

// info 单工具忙态切片（安装中 / 升级中）
export interface CodeCliToolBusySlice {
  // info 是否安装中
  installing: boolean;
  // info 是否升级中
  upgrading: boolean;
}

// info gateway 切片（仅 OpenClaw 工具订阅）
export interface CodeCliGatewaySlice {
  // info 是否运行中
  isRunning: boolean;
  // info 启停过渡态
  busy: boolean;
  // info 打开仪表盘
  openDashboard: () => void;
}

// info 托管服务切片（DSH / Hermes 各自订阅）
export interface CodeCliManagedSlice {
  // info 启动请求进行中
  launching: boolean;
  // info 是否运行中
  running: boolean;
  // info 启动中
  starting: boolean;
  // info 停止请求进行中
  stopping: boolean;
  // info 启动
  onLaunch: () => void;
  // info 停止（返回是否成功）
  onStop: () => Promise<boolean>;
  // info 打开 Web UI
  onOpenWebUi: () => Promise<void>;
}

// info 全局元信息切片（模型目录 / 终端 / 协议过滤 / 展示名解析）
export interface CodeCliMetaSlice {
  // info 模型目录
  models: CodeCliModelMeta[];
  // info 模型目录加载中
  modelsLoading: boolean;
  // info 可用终端
  terminals: TerminalInfo[];
  // info 按工具协议过滤供应商
  filterProviders: (toolId: string, candidate: ProviderAccount[]) => ProviderAccount[];
  // info 生成按供应商过滤模型的函数
  makeModelFilter: (providerId: string) => (model: CodeCliModelMeta) => boolean;
  // info 供应商/模型展示名解析
  resolveProviderMeta: ProviderMetaResolver;
}

// info 稳定操作集（生命周期内引用恒定，内部始终读取最新实现）
export interface CodeCliActions {
  // info 写单工具配置
  writeConfig: (
    toolId: string,
    patch: (prev: CodeCliToolState) => CodeCliToolState,
  ) => Promise<void>;
  // info 清空单工具配置
  clearConfig: (toolId: string) => Promise<void>;
  // info 拉全量配置
  refreshConfigs: () => Promise<void>;
  // info 拉供应商账户
  refreshProviders: () => Promise<void>;
  // info 安装工具
  install: (toolId: string) => Promise<void>;
  // info 升级工具
  upgrade: (toolId: string, targetVersion?: string) => Promise<void>;
  // info 卸载工具
  remove: (toolId: string) => Promise<boolean>;
  // info 查询工具依赖者
  getDependents: (toolId: string) => Promise<string[]>;
  // info 启动 gateway
  gatewayStart: () => Promise<void>;
  // info 停止 gateway
  gatewayStop: () => Promise<void>;
  // info 打开 gateway 仪表盘
  gatewayOpenDashboard: () => Promise<void>;
  // info 启动 DSH
  dshLaunch: () => Promise<void>;
  // info 停止 DSH
  dshStop: () => Promise<boolean>;
  // info 打开 DSH Web UI
  dshOpenWebUi: () => Promise<void>;
  // info 启动 Hermes
  hermesLaunch: () => Promise<void>;
  // info 停止 Hermes
  hermesStop: () => Promise<boolean>;
  // info 打开 Hermes Web UI
  hermesOpenWebUi: () => Promise<void>;
  // info 刷新自定义工具
  refreshBinary: () => void;
  // info 自定义工具变更回调
  onCustomToolsChanged: () => void;
}

// info store 快照（provider 每次渲染发布，store 内做稳定化）
export interface CodeCliSnapshot {
  // info 全量 per-tool 配置
  configs: CodeCliConfigs;
  // info 供应商账户
  accounts: ProviderAccount[];
  // info 版本状态
  statuses: Record<string, VersionStatus>;
  // info 安装中工具集合
  installing: Set<string>;
  // info 升级中工具集合
  upgrading: Set<string>;
  // info 最近一次安装错误
  installError?: { toolId: string; message: string };
  // info 自定义工具列表
  customTools: CustomToolDefinition[];
  // info 元信息切片
  meta: CodeCliMetaSlice;
  // info gateway 切片
  gateway: CodeCliGatewaySlice;
  // info DSH 切片
  dsh: CodeCliManagedSlice;
  // info Hermes 切片
  hermes: CodeCliManagedSlice;
  // info 侧栏工具
  sidebarTools: readonly CliToolOption[];
  // info 供应商摘要
  providerSummaries: Record<string, string>;
  // info 稳定操作集
  actions: CodeCliActions;
}
