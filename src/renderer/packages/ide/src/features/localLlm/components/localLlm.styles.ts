/**
 * 本地 LLM 管理页共用的页面、门控与顶部区域 styled-components。
 *
 * 颜色、字号、字重与圆角全部引用共享主题令牌，保证明暗主题即时切换。
 */
import styled, { createGlobalStyle } from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 管理页弹窗统一皮肤：圆角、描边与标题层级（挂载点为窗口根，作用域由 rootClassName 收敛）
export const LocalLlmModalSkin = createGlobalStyle`
  .local-llm-modal .ant-modal-content {
    border: 1px solid var(--void-border);
    border-radius: var(--void-radius-lg);
    background: var(--void-bg-1);
    box-shadow: var(--void-shadow-card);
  }

  .local-llm-modal .ant-modal-header {
    margin-bottom: 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--void-border-soft);
    background: transparent;
  }

  .local-llm-modal .ant-modal-title {
    font-size: 19px;
    font-weight: 700;
    letter-spacing: -0.2px;
  }

  .local-llm-modal .ant-modal-body {
    font-size: var(--void-font-size-md);
  }

  /* 弹窗内分段器：下沉轨道 + 白色活动胶囊（Plinth segmented 形态） */
  .local-llm-modal .ant-segmented {
    background: var(--void-bg-2);
    border: 1px solid var(--void-border-soft);
    border-radius: var(--void-pill);
    padding: 3px;
  }

  .local-llm-modal .ant-segmented .ant-segmented-item {
    border-radius: var(--void-pill);
    color: var(--void-fg-1);
  }

  .local-llm-modal .ant-segmented .ant-segmented-item-selected {
    background: var(--void-bg-0);
    color: var(--void-fg-0);
    font-weight: 600;
    box-shadow: var(--void-shadow-card);
  }
`;

// 页面根容器：铺满窗口并允许子区域独立滚动
export const PageRoot = styled.div`
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: ${theme.background};
  color: ${theme.textPrimary};
  font-family: var(--void-ui-font-family);
  font-size: var(--void-font-size-md);
`;

// 门控状态下的居中容器
export const CenterFill = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
`;

// 门控状态卡片
export const GateCard = styled.section`
  width: 100%;
  max-width: 520px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 32px 28px;
  text-align: center;
  background: ${theme.panel};
  border: 1px solid ${theme.border};
  border-radius: var(--void-radius-lg);
  box-shadow: ${theme.shadow};
`;

// 门控状态图标底座
export const GateIcon = styled.span`
  width: 52px;
  height: 52px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--void-radius-lg);
  background: ${theme.selected};
  color: ${theme.accent};

  svg {
    width: 26px;
    height: 26px;
  }
`;

// 门控状态标题
export const GateTitle = styled.h1`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  line-height: 1.4;
  color: ${theme.textPrimary};
`;

// 说明正文
export const BodyText = styled.p`
  margin: 0;
  max-width: 420px;
  font-size: var(--void-font-size-sm);
  line-height: 1.6;
  color: ${theme.textSecondary};
`;

// 弱化说明文字
export const MutedText = styled.span`
  font-size: var(--void-font-size-sm);
  line-height: 1.5;
  color: ${theme.textMuted};
`;

// 就绪工作区根容器
export const WorkspaceRoot = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 顶部标题与摘要栏
export const TopBar = styled.header`
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 18px 24px 14px;
  border-bottom: 1px solid ${theme.border};
  background: ${theme.background};
`;

// 顶部标题与摘要主体
export const TopBarMain = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// 页面标题
export const PageTitle = styled.h1`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  line-height: 1.35;
  color: ${theme.textPrimary};
`;

// 标题下方的摘要行
export const SummaryLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  font-size: var(--void-font-size-sm);
  color: ${theme.textMuted};
`;

// 顶部右侧操作区：图标按钮统一收进面板轨道，hover 有底
export const TopBarActions = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  padding: 4px 6px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-lg);
  background: ${theme.panel};

  .anticon {
    color: ${theme.textSecondary};
  }
`;

// 小号状态或信息标签
export const Chip = styled.span<{ $tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--void-pill);
  border: 1px solid ${theme.borderSoft};
  background: ${({ $tone }) =>
    $tone === 'accent'
      ? theme.accentSoft
      : $tone === 'success'
        ? theme.successSoft
        : $tone === 'warning'
          ? theme.warningSoft
          : $tone === 'danger'
            ? theme.dangerSoft
            : theme.overlay};
  color: ${({ $tone }) =>
    $tone === 'accent'
      ? theme.accent
      : $tone === 'success'
        ? theme.success
        : $tone === 'warning'
          ? theme.warning
          : $tone === 'danger'
            ? theme.danger
            : theme.textSecondary};
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-medium);
  line-height: 1.5;
  white-space: nowrap;
`;

// 统一失败提示条
export const FailureBanner = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 10px 24px 0;
  padding: 8px 12px;
  border: 1px solid ${theme.border};
  border-radius: var(--void-radius-md);
  background: ${theme.dangerSoft};
  color: ${theme.danger};
  font-size: var(--void-font-size-sm);
  line-height: 1.5;
`;

// 失败提示文案
export const FailureText = styled.span`
  flex: 1;
  min-width: 0;
`;

// 模型库与详情栏的横向布局
export const MainLayout = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
`;

// 左侧模型库列
export const LibraryColumn = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 受信分发清单中的可安装版本区块
export const DistributionSection = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
`;

// 单个可安装版本的横向行
export const DistributionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// 可安装版本文字
export const DistributionLabel = styled.span`
  color: ${theme.textSecondary};
  font-size: var(--void-font-size-sm);
`;

/* ---------- 设计基元：对齐参考项目的分区、状态徽章、进度与数值排印 ---------- */

// 分区卡片：图标页眉 + 标题 + 提示 + 操作区 + 内容
export const SectionCard = styled.section`
  border: 1px solid ${theme.border};
  border-radius: var(--void-radius-lg);
  background: ${theme.panel};
  overflow: hidden;
`;

// 分区页眉行
export const SectionHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
`;

// 分区图标底座
export const SectionIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  flex-shrink: 0;
  border-radius: var(--void-radius-md);
  background: ${theme.accentSoft};
  color: ${theme.accent};

  .anticon,
  svg {
    font-size: 15px;
  }
`;

// 分区标题文字块
export const SectionTitles = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
`;

// 分区主标题
export const SectionTitle = styled.h2`
  margin: 0;
  font-size: var(--void-font-size-md);
  font-weight: var(--void-font-weight-semibold);
  line-height: 1.4;
  color: ${theme.textPrimary};
`;

// 分区副题提示
export const SectionHint = styled.p`
  margin: 0;
  font-size: var(--void-font-size-xs);
  line-height: 1.5;
  color: ${theme.textMuted};
`;

// 分区右侧操作区
export const SectionActions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
`;

// 状态徽章：图标 + 文案，tone 控制语义色；$dot 显示呼吸圆点
export const StatusPill = styled.span<{
  $tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
  $dot?: boolean;
}>`
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--void-pill);
  border: 1px solid
    ${({ $tone }) =>
      $tone === 'accent'
        ? theme.accent
        : $tone === 'success'
          ? theme.success
          : $tone === 'warning'
            ? theme.warning
            : $tone === 'danger'
              ? theme.danger
              : theme.borderSoft};
  background: ${({ $tone }) =>
    $tone === 'accent'
      ? theme.accentSoft
      : $tone === 'success'
        ? theme.successSoft
        : $tone === 'warning'
          ? theme.warningSoft
          : $tone === 'danger'
            ? theme.dangerSoft
            : theme.overlay};
  color: ${({ $tone }) =>
    $tone === 'accent'
      ? theme.accent
      : $tone === 'success'
        ? theme.success
        : $tone === 'warning'
          ? theme.warning
          : $tone === 'danger'
            ? theme.danger
            : theme.textSecondary};
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-medium);
  white-space: nowrap;

  .anticon,
  svg {
    font-size: 12px;
  }
`;

// 状态徽章内的呼吸圆点
export const PulseDot = styled.span`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: local-llm-pulse 1.6s ease-in-out infinite;

  @keyframes local-llm-pulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.35;
    }
  }
`;

// 细进度条：value 为 null 时显示行进条纹（不确定态）
export const ProgressBarTrack = styled.div`
  height: 6px;
  width: 100%;
  border-radius: var(--void-pill);
  background: ${theme.overlay};
  overflow: hidden;
`;

// 进度条实心段
export const ProgressBarFill = styled.div<{ $percent: number }>`
  height: 100%;
  width: ${({ $percent }) => Math.max(2, Math.min(100, $percent * 100))}%;
  border-radius: var(--void-pill);
  background: ${theme.accent};
  transition: width 0.2s ease;
`;

// 进度条条纹段（不确定态）
export const ProgressBarStripes = styled.div`
  height: 100%;
  width: 100%;
  border-radius: var(--void-pill);
  background-image: repeating-linear-gradient(
    -45deg,
    ${theme.accent} 0 8px,
    transparent 8px 16px
  );
  background-size: 22.6px 22.6px;
  animation: local-llm-stripes 0.8s linear infinite;

  @keyframes local-llm-stripes {
    to {
      background-position: 22.6px 0;
    }
  }
`;

// 等宽数字：表格与统计值右对齐用
export const MetricValue = styled.span`
  font-variant-numeric: tabular-nums;
  font-family: var(--void-code-font-family);
  font-size: var(--void-font-size-sm);
  color: ${theme.textSecondary};
`;

// 大数字统计块
export const StatBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 76px;
`;

// 统计块数值
export const StatNumber = styled.strong`
  font-variant-numeric: tabular-nums;
  font-size: 20px;
  font-weight: var(--void-font-weight-semibold);
  line-height: 1.2;
  color: ${theme.textPrimary};
`;

// 统计块标签
export const StatLabel = styled.span`
  font-size: var(--void-font-size-xs);
  color: ${theme.textMuted};
`;

// 可悬停行卡片：边框高亮 + 轻微上浮
export const HoverCard = styled.div<{ $active?: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid
    ${({ $active }) => ($active ? theme.accent : theme.border)};
  border-radius: var(--void-radius-md);
  background: ${({ $active }) => ($active ? theme.selected : theme.panel)};
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background 0.15s ease,
    transform 0.15s ease;

  &:hover {
    border-color: ${theme.accent};
    background: ${theme.overlay};
    transform: translateY(-1px);
  }
`;

// 行卡片左侧图标底座
export const RowIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  border-radius: var(--void-radius-md);
  border: 1px solid ${theme.borderSoft};
  background: ${theme.overlay};
  color: ${theme.accent};
  font-size: 16px;
`;

// 行卡片中部文字块
export const RowMain = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

// 行卡片标题行（名称 + 徽章）
export const RowTitleLine = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
`;

// 行卡片标题
export const RowTitle = styled.h3`
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--void-font-size-md);
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
`;

// 行卡片副题
export const RowSub = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--void-font-size-xs);
  color: ${theme.textMuted};
`;

// 行卡片右侧数值区
export const RowMetric = styled.span`
  flex-shrink: 0;
  min-width: 96px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-size: var(--void-font-size-xs);
  color: ${theme.textMuted};
`;

// 行卡片操作区
export const RowActions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
`;

// 键帽样式（快捷键提示）
export const KeyCap = styled.kbd`
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  border: 1px solid ${theme.border};
  border-radius: 4px;
  background: ${theme.overlay};
  color: ${theme.textMuted};
  font-family: var(--void-code-font-family);
  font-size: var(--void-font-size-xs);
  line-height: 18px;
`;

/* ---------- 详情面板与表单分组 ---------- */

// 详情区块：带分隔线的纵向分区
export const DetailSection = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 0;
  border-bottom: 1px solid ${theme.borderSoft};

  &:last-child {
    border-bottom: 0;
  }
`;

// 详情区块标题行
export const DetailSectionHead = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-semibold);
  letter-spacing: 0.4px;
  text-transform: uppercase;

  .anticon,
  svg {
    font-size: 12px;
  }
`;

// 键值信息网格
export const InfoGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 8px 14px;
`;

// 信息格：上标签下数值
export const InfoCell = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
`;

// 信息格标签
export const InfoLabel = styled.span`
  font-size: var(--void-font-size-xs);
  color: ${theme.textMuted};
`;

// 信息格数值
export const InfoValue = styled.span`
  font-variant-numeric: tabular-nums;
  font-size: var(--void-font-size-sm);
  color: ${theme.textPrimary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// 能力标记行：一组小徽章
export const CapabilityLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

// 表单分组：带小标题的字段簇
export const FieldGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.overlay};
`;

// 表单分组标题
export const FieldGroupTitle = styled.h4`
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textSecondary};

  .anticon,
  svg {
    font-size: 13px;
    color: ${theme.accent};
  }
`;
