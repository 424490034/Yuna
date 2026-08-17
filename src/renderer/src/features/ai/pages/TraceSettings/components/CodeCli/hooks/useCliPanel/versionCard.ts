// info 编码 CLI 版本卡片构建（纯函数：OpenClaw gateway 模式 / 常规安装启动模式）

// info versionCard 构建输入
export interface BuildVersionCardInput {
  isOpenClawTool: boolean;
  isProviderless: boolean;
  currentProviderId: string | null;
  // info 工具是否已安装（未安装时启动类操作不可用）
  installed: boolean;
  launchLoading: boolean;
  openclawGateway: {
    isRunning: boolean;
    busy: boolean;
    openDashboard: () => void;
  };
}

// info 构建版本卡片（OpenClaw 走 gateway 模式，其余走安装/启动模式）
export function buildVersionCard(input: BuildVersionCardInput) {
  const {
    isOpenClawTool,
    isProviderless,
    currentProviderId,
    installed,
    launchLoading,
    openclawGateway,
  } = input;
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
  return {
    visible: !isProviderless,
    // info 启动前置：非 provider-less + 已启用供应商 + 已安装（未安装先引导安装）
    canLaunch: !isProviderless && !!currentProviderId && installed,
    launching: launchLoading,
    running: false,
    stopping: false,
  };
}
