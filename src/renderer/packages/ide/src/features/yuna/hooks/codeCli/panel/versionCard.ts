// info 编码 CLI 版本卡片构建纯函数（OpenClaw gateway 模式 / DSH 与 Hermes 托管服务模式 / 常规安装启动模式）
// info 对应旧 useCliPanel/versionCard.ts 的平移拆分（保证 useCliPanelPure.ts 单文件行数达标）
// info 版本卡片行为开关集合
export interface BuildVersionCardInput {
  isOpenClawTool: boolean;
  isDeepSeekHarnessTool: boolean;
  isHermesTool: boolean;
  isProviderless: boolean;
  currentProviderId: string | null;
  // info 当前启用的 provider 配置（DSH 启动前需选模型）
  currentProviderConfig: { modelId: string | null } | null;
  // info 工具是否已安装（未安装时启动类操作不可用）
  installed: boolean;
  launchLoading: boolean;
  openclawGateway: {
    isRunning: boolean;
    busy: boolean;
    openDashboard: () => void;
  };
  // info DSH 控制器状态与操作
  deepSeekHarness?: {
    launching: boolean;
    running: boolean;
    starting: boolean;
    stopping: boolean;
    onStop: () => Promise<boolean>;
    onOpenWebUi: () => Promise<void>;
  };
  // info Hermes 控制器状态与操作
  hermesDashboard?: {
    launching: boolean;
    running: boolean;
    starting: boolean;
    stopping: boolean;
    onStop: () => Promise<boolean>;
    onOpenWebUi: () => Promise<void>;
  };
}

// info 构建版本卡片（OpenClaw 走 gateway 模式，DSH/Hermes 走托管服务模式，其余走安装/启动模式）
export function buildVersionCard(input: BuildVersionCardInput) {
  const {
    isOpenClawTool,
    isDeepSeekHarnessTool,
    isHermesTool,
    isProviderless,
    currentProviderId,
    currentProviderConfig,
    installed,
    launchLoading,
    openclawGateway,
    deepSeekHarness,
    hermesDashboard,
  } = input;
  // info OpenClaw：gateway 启停卡片
  if (isOpenClawTool) {
    return {
      visible: true,
      gatewayMode: true,
      gatewayRunning: openclawGateway.isRunning,
      gatewayBusy: openclawGateway.busy,
      onOpenDashboard: openclawGateway.openDashboard,
      canLaunch: false,
      launching: false,
      running: false,
      stopping: false,
    };
  }
  // info DSH：托管服务启停卡片（启动前置：已安装 + 已选模型）
  if (isDeepSeekHarnessTool && deepSeekHarness) {
    return {
      visible: true,
      canLaunch: installed && !!currentProviderConfig?.modelId,
      launching: deepSeekHarness.launching || deepSeekHarness.starting,
      running: deepSeekHarness.running,
      stopping: deepSeekHarness.stopping,
      onStop: deepSeekHarness.onStop,
      onOpenWebUi: deepSeekHarness.onOpenWebUi,
    };
  }
  // info Hermes：托管服务启停卡片（启动前置：仅要求已安装）
  if (isHermesTool && hermesDashboard) {
    return {
      visible: true,
      canLaunch: installed,
      launching: hermesDashboard.launching || hermesDashboard.starting,
      running: hermesDashboard.running,
      stopping: hermesDashboard.stopping,
      onStop: hermesDashboard.onStop,
      onOpenWebUi: hermesDashboard.onOpenWebUi,
    };
  }
  // info 常规工具：安装/升级/卸载/启动卡片（provider-less 无需供应商直接可启动）
  return {
    visible: true,
    canLaunch: installed && (isProviderless || !!currentProviderId),
    launching: launchLoading,
    running: false,
    stopping: false,
  };
}
