import type { GatewayManager } from '../gateway/manager';

/** 扩展上下文 */
export interface ExtensionContext {
  gatewayManager: GatewayManager;
}

/** 基础扩展接口 */
export interface Extension {
  id: string;
  setup(ctx: ExtensionContext): void | Promise<void>;
  teardown?(): void | Promise<void>;
}

/** 市场搜索参数 */
export interface MarketplaceSearchParams {
  query: string;
  mode?: string;
  limit?: number;
}

/** 市场安装参数 */
export interface MarketplaceInstallParams {
  skillId: string;
}

/** 市场技能结果 */
export interface MarketplaceSkillResult {
  id: string;
  name: string;
  description: string;
  version?: string;
}

/** 市场能力描述 */
export interface MarketplaceCapability {
  mode: string;
  canSearch: boolean;
  canInstall: boolean;
  reason?: string;
}

/** 市场供应者扩展接口 */
export interface MarketplaceProviderExtension extends Extension {
  getCapability(): Promise<MarketplaceCapability>;
  search(params: MarketplaceSearchParams): Promise<MarketplaceSkillResult[]>;
  install(params: MarketplaceInstallParams): Promise<void>;
}

/** 类型守卫 */
export function isMarketplaceProviderExtension(ext: Extension): ext is MarketplaceProviderExtension {
  return 'getCapability' in ext && 'search' in ext && 'install' in ext;
}
