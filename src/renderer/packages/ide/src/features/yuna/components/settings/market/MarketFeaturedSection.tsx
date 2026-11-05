/**
 * MarketFeaturedSection — 各 tab 精选大卡区（内置静态索引）
 *
 * 位于 chips 上方，展示 2-4 条精选条目；技能精选打开详情抽屉（仅基础字段 + 外链），
 * 其余 tab 精选沿用系统浏览器打开详情链接。
 */

import { useCallback, useState } from 'react';
import { useI18n } from '../../../i18n';
import { SkillDetailDrawer } from './SkillDetailDrawer';
import featuredJson from './featuredIndex.json';
import {
  parseFeaturedIndex,
  pickFeatured,
  type FeaturedEntry,
  type FeaturedTabId,
} from './marketFeaturedCore';
import type { MarketSkillItem } from '../SkillMarketView';

/** 内置索引（模块加载时解析一次） */
const FEATURED_INDEX = parseFeaturedIndex(featuredJson);

/** 精选区属性 */
export interface MarketFeaturedSectionProps {
  /** 当前 tab */
  tab: FeaturedTabId;
  /** 平台 shell（打开外部链接） */
  shell: NonNullable<Window['yunaShell']> | null;
}

/** 精选抽屉状态 */
interface FeaturedDetailState {
  /** 抽屉展示条目 */
  item: MarketSkillItem;
  /** 外链地址 */
  url: string;
}

/** 精选大卡区 */
export function MarketFeaturedSection({ tab, shell }: MarketFeaturedSectionProps) {
  const { t } = useI18n();
  // info 技能精选详情抽屉状态
  const [detail, setDetail] = useState<FeaturedDetailState | null>(null);
  const items = pickFeatured(FEATURED_INDEX, tab);

  /** 打开精选条目：技能走抽屉（无市场安装标识，跳过详情接口），其余保持外链 */
  const openFeatured = useCallback(
    (entry: FeaturedEntry) => {
      if (tab === 'skills') {
        setDetail({
          item: {
            slug: entry.id,
            name: entry.name,
            description: entry.description,
            version: '',
            source: 'clawhub',
            installIdentifier: entry.id,
          },
          url: entry.url,
        });
        return;
      }
      void shell?.invoke('shell:openExternalUrl', entry.url).catch(() => undefined);
    },
    [tab, shell],
  );

  /** 关闭精选详情抽屉 */
  const closeDetail = useCallback(() => setDetail(null), []);

  /** 打开精选条目外链 */
  const openExternal = useCallback(() => {
    if (!detail) {
      return;
    }
    void shell?.invoke('shell:openExternalUrl', detail.url).catch(() => undefined);
  }, [detail, shell]);

  if (items.length === 0) {
    return null;
  }
  return (
    <>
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
                  onClick={() => openFeatured(item)}
                >
                  {t('market.featured.open')}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
      <SkillDetailDrawer
        open={detail !== null}
        item={detail?.item ?? null}
        shell={shell}
        installable={false}
        skipDetail
        onOpenExternal={openExternal}
        onClose={closeDetail}
      />
    </>
  );
}
