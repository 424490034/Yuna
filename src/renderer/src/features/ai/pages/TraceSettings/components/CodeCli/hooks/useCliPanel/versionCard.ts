// info 编码 CLI 版本卡片构建（纯函数：OpenClaw gateway 模式 / 常规安装启动模式）

// info versionCard 构建输入
export interface BuildVersionCardInput {
  isOpenClawTool: boolean;
  isProviderless: boolean;
  currentProviderId: string | null;
  launchLoading: boolean;
  openclawGateway: {
    isRunning: boolean;
    busy: boolean;
    openDashboard: () => void;
  };
}

// info 构建版本卡片（OpenClaw 走 gateway 模式，其余走安装/启动模式）
export function buildVersionCard(input: BuildVersionCardInput) {
  const { isOpenClawTool, isProviderless, currentProviderId, launchLoading, openclawGateway } =
    input;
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
    // info own-login / gateway 启用后同样可启动（own-login 用 CLI 自身登录态）
    canLaunch: !isProviderless && !!currentProviderId,
    launching: launchLoading,
    running: false,
    stopping: false,
  };
}
