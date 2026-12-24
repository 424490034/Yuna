// info 思考档位徽标：auto 展示「自动待定 + 已解析等级」双字形（6px 间距防粘连），
// info 其余档位展示单档位文案，复用既有徽标修饰类与 --void-* 令牌
import type { ThinkingLevel } from '../../types/ipcTypes';
import { useI18n } from '../../i18n';
import { isAutoThinkingLevel, resolveThinkingAutoBadge } from '../../utils/thinkingBadgeGlyph';

// info 思考档位徽标属性
interface ThinkingLevelBadgeProps {
  // info 当前思考档位
  level: ThinkingLevel;
  // info 模型支持的标准深度档位（可选，用于解析 auto 已解析等级）
  supportedStandardEfforts?: readonly string[];
}

// info 思考档位徽标实现
export function ThinkingLevelBadge({ level, supportedStandardEfforts }: ThinkingLevelBadgeProps) {
  const { t } = useI18n();

  // info auto 档：双字形（自动 + 已解析），两枚 glyph 独立节点 + 间距防粘连
  if (isAutoThinkingLevel(level)) {
    const display = resolveThinkingAutoBadge(supportedStandardEfforts);
    const resolvedText = t(`thinking.badge.${display.resolvedLevel}`);
    const title = t('thinking.badge.autoResolved', { level: resolvedText });
    return (
      <span
        className="ref-model-dd-tag ref-model-dd-tag--think ref-model-dd-tag--think-auto"
        title={title}
        aria-label={title}
      >
        <span className="ref-think-badge-glyphs" aria-hidden>
          <span className="ref-think-glyph ref-think-glyph--auto">{display.autoGlyph}</span>
          <span
            className={`ref-think-glyph ref-think-glyph--resolved ref-think-glyph--resolved--${display.resolvedLevel}`}
          >
            {display.resolvedGlyph}
          </span>
        </span>
      </span>
    );
  }

  // info 其余档位：保留原单档位文案与徽标修饰类
  return (
    <span
      className={`ref-model-dd-tag ref-model-dd-tag--think ref-model-dd-tag--think-${level}`}
      title={t('thinking.badgeTitle')}
    >
      {t(`thinking.badge.${level}`)}
    </span>
  );
}
