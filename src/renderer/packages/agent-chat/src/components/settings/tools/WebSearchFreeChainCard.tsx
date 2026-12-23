// info 免费源说明卡（无需 Key，展示当前降级顺序，不可编辑）
import { WEB_SEARCH_FREE_CHAIN_NAMES } from './webSearchProviderCatalog';

// info 卡片入参
export interface WebSearchFreeChainCardProps {
  // info i18n 翻译函数
  t: (key: string) => string;
}

/**
 * 免费源说明卡片
 */
export function WebSearchFreeChainCard({ t }: WebSearchFreeChainCardProps) {
  return (
    <section className="ref-ws-free-card">
      <div className="ref-ws-provider-head">
        <span className="ref-ws-provider-name">{t('settings.builtinTools.ws.freeChainTitle')}</span>
        <span className="ref-mcp-status ref-mcp-status--connected">
          {t('settings.builtinTools.ws.freeBadge')}
        </span>
      </div>
      <p className="ref-ws-provider-desc">{t('settings.builtinTools.ws.freeChainDesc')}</p>
      <p className="ref-ws-free-chain">{WEB_SEARCH_FREE_CHAIN_NAMES.join(' → ')}</p>
    </section>
  );
}
