import type {
  Extension,
  ExtensionContext,
  MarketplaceProviderExtension,
  MarketplaceCapability,
} from '../types';
import type {
  MarketplaceSearchParams,
  MarketplaceInstallParams,
  MarketplaceSkillResult,
} from '../types';

/**
 * ClawHub 市场扩展（社区版禁用）
 * 保留接口定义但功能已禁用
 */
class ClawHubMarketplaceExtension implements MarketplaceProviderExtension {
  readonly id = 'builtin/clawhub-marketplace';

  setup(_ctx: ExtensionContext): void {
    // 社区版中 ClawHub 市场已禁用
  }

  async getCapability(): Promise<MarketplaceCapability> {
    return {
      mode: 'local-only',
      canSearch: false,
      canInstall: false,
      reason: 'marketplace-disabled',
    };
  }

  async search(_params: MarketplaceSearchParams): Promise<MarketplaceSkillResult[]> {
    throw new Error('市场搜索已禁用');
  }

  async install(_params: MarketplaceInstallParams): Promise<void> {
    throw new Error('市场安装已禁用');
  }
}

export function createClawHubMarketplaceExtension(): Extension {
  return new ClawHubMarketplaceExtension();
}
