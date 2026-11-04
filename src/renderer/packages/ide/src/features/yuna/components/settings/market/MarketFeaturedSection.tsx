/**
 * MarketFeaturedSection — 各 tab 精选大卡区（内置静态索引）
 *
 * 位于 chips 上方，展示 2-4 条精选条目；点击「查看」经系统浏览器打开详情链接。
 */

import { useI18n } from '../../../i18n';
import featuredJson from './featuredIndex.json';
import {
  parseFeaturedIndex,
  pickFeatured,
  type FeaturedTabId,
} from './marketFeaturedCore';

/** 内置索引（模块加载时解析一次） */
const FEATURED_INDEX = parseFeaturedIndex(featuredJson);

/** 精选区属性 */
export interface MarketFeaturedSectionProps {
  /** 当前 tab */
  tab: FeaturedTabId;
  /** 平台 shell（打开外部链接） */
  shell: NonNullable<Window['yunaShell']> | null;
}

/** 精选大卡区 */
export function MarketFeaturedSection({ tab, shell }: MarketFeaturedSectionProps) {
  const { t } = useI18n();
  const items = pickFeatured(FEATURED_INDEX, tab);
  if (items.length === 0) {
    return null;
  }
  return (
    <section className="ref-market-featured" aria-label={t('market.featured.title')}>
      <div className="ref-market-featured-head">
        <h2 className="ref-market-featured-title">{t('market.featured.title')}</h2>
        <span className="ref-market-featured-sub">{t('market.featured.subtitle')}</span>
      </div>
      <div className="ref-market-featured-grid">
        {items.map((item) => (
          <article className="ref-market-featured-card" key={item.id}>
            <div className="ref-market-featured-card-head">
              <span className="ref-market-featured-avatar" aria-hidden>
                {item.name.charAt(0).toUpperCase()}
              </span>
              <span className="ref-market-featured-name" title={item.name}>
                {item.name}
              </span>
            </div>
            <p className="ref-market-featured-desc">{item.description}</p>
            <div className="ref-market-featured-foot">
              <div className="ref-market-featured-badges">
                {item.badges.map((badge) => (
                  <span key={badge} className="ref-market-badge">
                    {badge}
                  </span>
                ))}
              </div>
              <button
                type="button"
                className="ref-market-install-btn"
                onClick={() => {
                  void shell
                    ?.invoke('shell:openExternalUrl', item.url)
                    .catch(() => undefined);
                }}
              >
                {t('market.featured.open')}
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
