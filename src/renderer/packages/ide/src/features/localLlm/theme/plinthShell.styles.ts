/**
 * Plinth 形态外壳样式：应用骨架、左导航栏、顶栏状态胶囊、页头与通用组件皮肤。
 */
import styled, { createGlobalStyle } from 'styled-components';
import { localLlmTheme as theme } from './localLlmTheme';
import { PT_COLORS as c, PT_MOTION as m, PT_RADIUS as r, PT_SPACE as s, PT_TYPE as t } from './plinthTokens';

// 石板局部令牌：按主题方向取「深色端」做石面、「浅色端」做文字，明暗下均为恒深石板
export const SlabSkin = createGlobalStyle`
  :root[data-color-scheme='light'] {
    --llm-slab-from: color-mix(in srgb, var(--void-fg-0) 92%, transparent);
    --llm-slab-to: color-mix(in srgb, var(--void-fg-0) 76%, var(--void-bg-1));
    --llm-slab-hair: color-mix(in srgb, var(--void-fg-0) 60%, var(--void-bg-1));
    --llm-slab-ink: var(--void-bg-0);
    --llm-slab-meta: color-mix(in srgb, var(--void-bg-0) 66%, transparent);
  }

  :root[data-color-scheme='dark'],
  :root:not([data-color-scheme]) {
    --llm-slab-from: color-mix(in srgb, var(--void-bg-0) 70%, black);
    --llm-slab-to: var(--void-bg-0);
    --llm-slab-hair: var(--void-border);
    --llm-slab-ink: var(--void-fg-0);
    --llm-slab-meta: var(--void-fg-2);
  }
`;

// 应用骨架：左 rail + 右主列
export const AppShell = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  background: ${c.paper};
  color: ${c.ink};
  font-family: var(--void-ui-font-family);
  font-size: ${t.body};
`;

// 左侧导航栏
export const Rail = styled.nav`
  width: ${s.railWidth};
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  padding: 14px 10px 12px;
  border-right: 1px solid ${c.hairline};
  background: ${c.paper};
  overflow-y: auto;
  scrollbar-width: none;
`;

// rail 顶部品牌徽标
export const RailBrand = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 10px;
  flex: none;
`;

// 品牌徽标方块
export const Emblem = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: linear-gradient(160deg, ${c.slabTop}, ${theme.textPrimary} 130%);
  color: ${c.paper};
  font-size: 20px;
  font-weight: 700;
`;

// rail 底部固定组
export const RailFoot = styled.div`
  margin-top: auto;
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// rail 单项：图标在上文字在下
export const RailItem = styled.button<{ $active: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 58px;
  padding: 8px 4px;
  border: 1.5px solid transparent;
  border-radius: ${r.row};
  background: ${({ $active }) => ($active ? c.pebble : 'transparent')};
  color: ${({ $active }) => ($active ? c.ink : c.secondary)};
  cursor: pointer;
  transition:
    background ${m.select} ${m.easeStandard},
    color ${m.select} ${m.easeStandard},
    border-color ${m.select} ${m.easeStandard},
    transform ${m.fast} ${m.easeStandard};

  .anticon,
  svg {
    font-size: 20px;
  }

  span {
    font-size: ${t.badge};
    line-height: 1.2;
    white-space: nowrap;
  }

  &:hover {
    background: ${c.chip};
    color: ${c.ink};
  }

  &:active {
    transform: scale(${m.pressScale});
  }

  ${({ $active }) =>
    $active
      ? `border-color: ${c.outline};
         font-weight: 600;`
      : ''}
`;

// 右主列
export const MainCol = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 顶栏
export const TopBar = styled.header`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 22px 0;
  flex-shrink: 0;
`;

// 顶栏右侧操作区
export const TopActions = styled.div`
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
`;

// 状态胶囊：圆点 + 文案
export const StatusPill = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: ${s.controlHeightSm};
  padding: 0 14px;
  border: 1px solid ${c.hairline};
  border-radius: ${r.full};
  background: ${c.pebble};
  color: ${c.text};
  font-size: ${t.meta};
  font-variant-numeric: tabular-nums;
`;

// 状态胶囊圆点
export const StatusDot = styled.span<{ $tone?: 'success' | 'warning' | 'danger' | 'idle' }>`
  width: ${s.dot};
  height: ${s.dot};
  border-radius: ${r.full};
  flex-shrink: 0;
  background: ${({ $tone }) =>
    $tone === 'success'
      ? c.success
      : $tone === 'warning'
        ? c.warning
        : $tone === 'danger'
          ? c.danger
          : c.secondary};
  ${({ $tone }) =>
    $tone === 'success'
      ? `animation: plinth-breathe 1.4s ${m.easeStandard} infinite alternate;
         @keyframes plinth-breathe {
           from { opacity: 1; }
           to { opacity: 0.45; }
         }`
      : ''}
`;

// 内容滚动区
export const ViewScroll = styled.main`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 22px 30px;
  scrollbar-width: thin;
`;

// 内容列（限宽居中）
export const ViewCol = styled.div`
  max-width: ${s.contentMax};
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: ${s.pageGap};
`;

// 页头：eyebrow + 大标题 + 右侧 chip 行
export const ViewHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 14px;
  padding-top: 6px;
`;

// eyebrow 引导语：大写字距小字
export const Eyebrow = styled.p`
  margin: 0 0 2px;
  font-size: ${t.eyebrow};
  font-weight: 600;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: ${c.secondary};
`;

// 页面大标题
export const ViewTitle = styled.h1`
  margin: 0;
  font-size: ${t.viewTitle};
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.5px;
  color: ${c.ink};
`;

// 页头右侧徽章行
export const HeadChips = styled.div`
  margin-left: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-bottom: 4px;
`;

// 胶囊 chip
export const ChipPill = styled.span<{ $tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 0 13px;
  border: 1px solid
    ${({ $tone }) => ($tone === 'neutral' ? c.hairline : 'transparent')};
  border-radius: ${r.full};
  background: ${({ $tone }) =>
    $tone === 'accent'
      ? c.actionSoft
      : $tone === 'success'
        ? c.successSoft
        : $tone === 'warning'
          ? c.warningSoft
          : $tone === 'danger'
            ? c.dangerSoft
            : c.chip};
  color: ${({ $tone }) =>
    $tone === 'accent'
      ? theme.accent
      : $tone === 'success'
        ? c.success
        : $tone === 'warning'
          ? c.warning
          : $tone === 'danger'
            ? c.danger
            : c.text};
  font-size: ${t.badge};
  font-weight: 600;
  letter-spacing: 0.3px;
  white-space: nowrap;

  .anticon,
  svg {
    font-size: 13px;
  }
`;

// 页内 tab 胶囊组
export const TabRow = styled.div`
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
`;

// 页内 tab 胶囊
export const TabPill = styled.button<{ $active: boolean }>`
  min-height: ${s.controlHeightSm};
  padding: 0 18px;
  border: 1px solid ${({ $active }) => ($active ? 'transparent' : c.hairline)};
  border-radius: ${r.full};
  background: ${({ $active }) => ($active ? theme.textPrimary : c.pebble)};
  color: ${({ $active }) => ($active ? c.paper : c.text)};
  font-size: ${t.meta};
  font-weight: 600;
  cursor: pointer;
  transition:
    background ${m.select} ${m.easeStandard},
    color ${m.select} ${m.easeStandard},
    transform ${m.fast} ${m.easeStandard};

  &:hover {
    background: ${({ $active }) => ($active ? theme.textPrimary : c.chip)};
  }

  &:active {
    transform: scale(${m.pressScale});
  }
`;

// 石板主面板
export const Slab = styled.section`
  flex-shrink: 0;
  margin: 4px 24px 8px;
  border: 1px solid ${c.slabHair};
  border-radius: ${r.slab};
  background: linear-gradient(205deg, ${c.slabTop}, ${c.slabBottom} 70%);
  box-shadow: ${theme.shadow};
  padding: 26px 26px 22px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
`;

// 石板 eyebrow
export const SlabEyebrow = styled.p`
  margin: 0;
  font-size: ${t.eyebrow};
  font-weight: 600;
  letter-spacing: 3.2px;
  text-transform: uppercase;
  color: ${c.slabMeta};
`;

// 石板大标题
export const SlabTitle = styled.h2`
  margin: 0;
  font-size: ${t.slabHead};
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.4px;
  color: ${c.slabInk};
`;

// 石板副题
export const SlabSub = styled.p`
  margin: 0;
  font-size: ${t.meta};
  color: ${c.slabMeta};
`;

// 石板内实时指标胶囊
export const SlabLive = styled.div`
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: center;
  gap: 14px;
  padding: 7px 16px;
  border: 1px solid ${c.slabHair};
  border-radius: ${r.full};
  background: color-mix(in srgb, ${c.slabInk} 8%, transparent);
  color: ${c.slabMeta};
  font-size: ${t.meta};

  b {
    color: ${c.slabInk};
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
`;

// 石板操作行：按钮统一胶囊形
export const SlabActions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: center;

  .ant-btn {
    border-radius: ${r.full};
    min-height: 40px;
    padding: 0 22px;
    font-weight: 600;
  }
`;

// 面板卡（pebble 大圆角）
export const Panel = styled.section`
  border: 1px solid ${c.hairline};
  border-radius: ${r.panel};
  background: ${c.pebble};
  padding: ${s.cardPadding};
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

// 面板头：标题 + 右侧提示/操作
export const PanelHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;

  h3 {
    margin: 0;
    font-size: ${t.section};
    font-weight: 700;
    letter-spacing: -0.2px;
    color: ${c.ink};
  }

  .hint {
    font-size: ${t.meta};
    color: ${c.secondary};
  }
`;

// 面板头右侧推挤
export const PanelPush = styled.div`
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
`;

// 行卡：70px 级圆角行
export const RowCard = styled.div<{ $active?: boolean }>`
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: ${s.rowHeight};
  padding: 12px 18px;
  border: 1.5px solid ${({ $active }) => ($active ? theme.accent : c.hairline)};
  border-radius: ${r.row};
  background: ${c.pebble};
  cursor: pointer;
  transition:
    border-color ${m.select} ${m.easeStandard},
    background ${m.select} ${m.easeStandard},
    transform ${m.select} ${m.easeStandard};

  &:hover {
    border-color: ${c.outline};
    background: ${c.chip};
    transform: translateY(${m.lift});
  }

  &:active {
    transform: scale(${m.pressScale});
  }
`;

// 行卡圆形图标底座
export const RowThumb = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border: 1px solid ${c.hairline};
  border-radius: ${r.full};
  background: ${c.chip};
  color: ${theme.accent};
  font-size: 19px;
`;

// 行卡主体文字列
export const RowBody = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
`;

// 行卡标题
export const RowName = styled.strong`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${t.item};
  font-weight: 600;
  color: ${c.ink};
`;

// 行卡副行
export const RowMeta = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${t.meta};
  color: ${c.secondary};
`;

// 行卡尾部徽章列
export const RowTail = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  flex-wrap: wrap;
  justify-content: flex-end;
`;

// 大数字
export const BigNumber = styled.strong`
  font-size: ${t.numeric};
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.5px;
  font-variant-numeric: tabular-nums;
  color: ${c.ink};
`;

// 等宽代码文本
export const MonoText = styled.code`
  font-family: var(--void-code-font-family);
  font-size: ${t.meta};
  color: ${c.text};
`;

// 三列统计网格
export const StatGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 14px;
`;
