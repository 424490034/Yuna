// info OpenClaw 全局配置类型定义
export type OpenClawControl = {
  // info 主题设置
  theme: 'light' | 'dark' | 'system';
  // info 网关自动启动
  gatewayAutoStart: boolean;
  // info 网关端口
  gatewayPort: number;
  // info 网关令牌
  gatewayToken: string;
  // info 代理启用
  proxyEnabled: boolean;
  // info 代理服务器
  proxyServer: string;
  // info HTTP代理
  proxyHttpServer: string;
  // info HTTPS代理
  proxyHttpsServer: string;
  // info 全局代理
  proxyAllServer: string;
  // info 代理绕过规则
  proxyBypassRules: string;
  // info 侧边栏折叠
  sidebarCollapsed: boolean;
  // info 开发者模式解锁
  devModeUnlocked: boolean;
  // info 引导设置完成标记
  setupComplete: boolean;
};
