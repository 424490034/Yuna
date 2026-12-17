/**
 * dshPrimitivesDisclosure — 披露行与文字扫光原语（渲染层宿主等价实现）。
 *
 * 官方 primitives 以 CSS modules + ui-theme 令牌实现，宿主无该样式体系：
 * 这里按官方组件的属性面、交互语义与视觉规格用 styled-components 重述，
 * 颜色一律走 `--dsw-*` 别名层（已映射到 `--void-*` 令牌），明暗主题自动跟随。
 *
 * 语义要点（与官方一致）：
 *   - `expandable && expandOnRowClick` 时整行可点、可聚焦、支持 Enter/Space；
 *   - 行不可整行展开时，前置图标是独立按钮（aria-label = 标题）；
 *   - 运行态（running）用文字扫光表达进行中，扫光是装饰副本，不重复读屏；
 *   - `reduced motion` 下关闭扫光与过渡。
 */
import { memo, createContext, useContext, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import styled, { css, keyframes } from 'styled-components';

import { DshIconChevronDownOutline, DshIconChevronUpOutline } from './dshPrimitivesIconsCua';

/** 扫光动画：扫过（左→右） */
const shimmerSweep = keyframes`
  0% { transform: translateX(-100%); }
  66.6667%, 100% { transform: translateX(100%); }
`;

/** 扫光动画：高亮副本反向位移（保持字形位置一致） */
const shimmerHighlight = keyframes`
  0% { transform: translateX(100%); }
  66.6667%, 100% { transform: translateX(-100%); }
`;

/** 扫光根容器（宽度贴合内容） */
const ShimmerRoot = styled.span`
  position: relative;
  display: inline-grid;
  width: max-content;
  max-width: 100%;
  min-width: 0;
  vertical-align: top;
  color: inherit;
`;

/** 扫光内容行（基线与行内元素齐平） */
const ShimmerContent = styled.span`
  display: flex;
  align-items: center;
  min-width: 0;
`;

/** 扫光文本片段（装饰副本用属性承载文本，避免重复读屏） */
const ShimmerText = styled.span`
  color: inherit;
  &[data-shimmer-text]::after {
    content: attr(data-shimmer-text);
  }
`;

/** 扫光装饰层（绝对覆盖，不扩大祖先滚动区） */
const ShimmerDecoration = styled.span`
  position: absolute;
  inset: 0;
  overflow: clip;
  pointer-events: none;
  user-select: none;
  @media (prefers-reduced-motion: reduce) {
    display: none;
  }
`;

/** 扫光移动遮罩 */
const ShimmerSweep = styled.span`
  position: absolute;
  inset: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-shimmer);
  mask-image: linear-gradient(105deg, transparent 0%, black 40% 60%, transparent 100%);
  transform: translateX(-100%);
  animation: ${shimmerSweep} 1.5s steps(48, end) 0.3s infinite;
  & * {
    color: inherit !important;
  }
  & [data-shimmer-decoration] {
    background: currentColor;
  }
`;

/** 扫光高亮副本（与遮罩反向位移） */
const ShimmerHighlight = styled(ShimmerContent)`
  width: 100%;
  height: 100%;
  transform: translateX(100%);
  animation: ${shimmerHighlight} 1.5s steps(48, end) 0.3s infinite;
`;

/** 装饰副本标记（嵌套实例继承外层活动态） */
const DecorativeCopy = createContext<boolean | undefined>(undefined);

/** `inert` 属性：React 18 只接受字符串，React 19 接受布尔，非空字符串两边等价 */
const INERT_ATTR = { inert: 'inert' } as Record<string, string>;

/** 文字扫光 props（官方属性面） */
export interface DshTextShimmerProps {
  /** 文本或承载文本的展示性子节点（不传交互元素） */
  children: ReactNode;
  /** 是否播放扫光（嵌套实例继承外层活动态） */
  active?: boolean;
  /** 额外类名 */
  className?: string;
  /** 同时作用于基础与装饰副本的布局类名 */
  contentClassName?: string;
}

/** 文本片段（装饰副本内只占位，经伪元素显示） */
const ShimmerTextContent = (props: {
  children: ReactNode;
  className?: string;
}): ReactElement => {
  const decorative = useContext(DecorativeCopy);
  const generated = decorative === true && typeof props.children === 'string';
  return (
    <ShimmerText
      className={props.className}
      data-shimmer-text={generated ? (props.children as string) : undefined}
    >
      {generated ? null : props.children}
    </ShimmerText>
  );
};

/**
 * 文字扫光：运行中的文字带一条共享高亮，同时保留可选中的真实文本
 *
 * @param props 文本、活动态与布局类名
 * @returns 文本节点与可选装饰副本
 */
export const DshTextShimmer = memo(function DshTextShimmer(props: DshTextShimmerProps) {
  const { children, active = false, className, contentClassName } = props;
  const decorative = useContext(DecorativeCopy);
  if (decorative !== undefined) {
    return <ShimmerTextContent className={className}>{children}</ShimmerTextContent>;
  }
  const content = typeof children === 'string' ? <ShimmerTextContent>{children}</ShimmerTextContent> : children;
  return (
    <ShimmerRoot className={className} data-shimmer={active || undefined}>
      <DecorativeCopy.Provider value={false}>
        <ShimmerContent className={contentClassName}>{content}</ShimmerContent>
      </DecorativeCopy.Provider>
      {active ? (
        <ShimmerDecoration aria-hidden="true" {...INERT_ATTR}>
          <ShimmerSweep>
            <DecorativeCopy.Provider value={true}>
              <ShimmerHighlight className={contentClassName}>{content}</ShimmerHighlight>
            </DecorativeCopy.Provider>
          </ShimmerSweep>
        </ShimmerDecoration>
      ) : null}
    </ShimmerRoot>
  );
});

/** 图标空闲态类名（悬停时换成箭头） */
const ICON_IDLE_CLASS = 'dsh-disclosure-icon-idle';

/** 悬停箭头类名（默认透明，悬停显现） */
const CHEVRON_HOVER_CLASS = 'dsh-disclosure-chevron-hover';

/** 披露行根容器 */
const DisclosureRoot = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
`;

/** 披露行标题容器（带独立操作时留 8px 间隔） */
const DisclosureHeader = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
  &[data-has-accessory] {
    gap: 8px;
  }
`;

/** 披露行标题行（可整行展开时整行是按钮面） */
const DisclosureTitleRow = styled.div`
  flex: 1 1 auto;
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  height: calc(24px + var(--dsh-content-font-delta, 0px));
  min-width: 0;
  color: var(--dsw-alias-label-tertiary);
  transition: color 100ms ease;
  &[data-expandable] {
    cursor: pointer;
  }
  @media (hover: hover) {
    &:hover {
      color: var(--dsw-alias-label-secondary);
    }
    &:hover .${ICON_IDLE_CLASS} {
      opacity: 0;
    }
    &:hover .${CHEVRON_HOVER_CLASS} {
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

/** 前置图标盒子公共样式（16px 盒，内嵌 14px 字形） */
const leadingBase = css`
  position: relative;
  flex: none;
  width: calc(16px + var(--dsh-content-font-delta, 0px));
  height: calc(16px + var(--dsh-content-font-delta, 0px));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-right: 6px;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  & svg {
    width: calc(14px + var(--dsh-content-font-delta, 0px));
    height: calc(14px + var(--dsh-content-font-delta, 0px));
  }
`;

/** 前置图标按钮（独立展开入口） */
const LeadingButton = styled.button`
  ${leadingBase};
  cursor: pointer;
`;

/** 前置图标静态盒 */
const LeadingBox = styled.span`
  ${leadingBase};
`;

/** 空闲图标（悬停淡出） */
const IconIdle = styled.span`
  display: inline-flex;
  opacity: 1;
  transition: opacity 100ms ease;
  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

/** 悬停箭头（绝对居中，悬停淡入） */
const ChevronHover = styled.span`
  position: absolute;
  inset: 0;
  margin: auto;
  opacity: 0;
  transition: opacity 100ms ease;
  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

/** 标题文本（二级字号，行高随内容字号增量） */
const DisclosureTitle = styled.span`
  flex: none;
  font-size: var(--dsh-content-font-size-secondary, var(--void-font-size-md));
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
  color: inherit;
`;

/** 披露行 props（官方属性面） */
export interface DshDisclosureRowProps {
  /** 前置图标 */
  icon: ReactNode;
  /** 标题文案 */
  title: string;
  /** 是否展开 */
  open: boolean;
  /** 是否可展开 */
  expandable: boolean;
  /** 展开态切换回调 */
  onToggle: () => void;
  /** 所属操作进行中：整行标题播放扫光 */
  running?: boolean;
  /** 整行作为展开目标（标题行缩到内容宽度） */
  expandOnRowClick?: boolean;
  /** 折叠态图标在悬停时换成箭头 */
  previewChevron?: boolean;
  /** 展开时仍保留折叠态内容 */
  keepContentWhenOpen?: boolean;
  /** 折叠态附加内容 */
  collapsedContent?: ReactNode;
  /** 标题旁的独立操作（不在展开目标与扫光内） */
  headerAccessory?: ReactNode;
  /** 展开内容 */
  children?: ReactNode;
  /** 根容器类名 */
  className?: string;
  /** 标题行类名 */
  rowClassName?: string;
  /** 标题文本区类名 */
  contentClassName?: string;
  /** 标题与装饰副本共用的布局类名 */
  contentLayoutClassName?: string;
  /** 前置图标类名 */
  leadingClassName?: string;
  /** 箭头类名 */
  chevronClassName?: string;
  /** 标题类名 */
  titleClassName?: string;
}

/**
 * 披露行：一个受控标题 + 其展开内容
 *
 * 展开但不可再展开的行保留原图标、不提供切换入口（官方同语义）。
 *
 * @param props 视觉内容、受控状态与交互策略
 * @returns 披露行
 */
export const DshDisclosureRow = memo(function DshDisclosureRow(props: DshDisclosureRowProps) {
  const {
    icon,
    title,
    open,
    expandable,
    onToggle,
    running = false,
    expandOnRowClick = false,
    previewChevron = expandable,
    keepContentWhenOpen = false,
    collapsedContent,
    headerAccessory,
    children,
    className,
    rowClassName,
    contentClassName,
    contentLayoutClassName,
    leadingClassName,
    chevronClassName,
    titleClassName,
  } = props;
  // info 只有「可展开且整行可点」时标题行才成为交互目标（官方同判据）
  const rowExpands = expandable && expandOnRowClick;
  // info 前置图标按钮：阻止冒泡避免触发整行切换
  const toggleFromLeading = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    onToggle();
  };
  // info 键盘等价操作（Enter/Space）
  const toggleFromKeyboard = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!rowExpands || (event.key !== 'Enter' && event.key !== ' ')) {
      return;
    }
    event.preventDefault();
    onToggle();
  };
  const collapsedLeading = previewChevron ? (
    <>
      <IconIdle className={ICON_IDLE_CLASS}>{icon}</IconIdle>
      <ChevronHover className={`${CHEVRON_HOVER_CLASS} ${chevronClassName ?? ''}`}>
        <DshIconChevronDownOutline />
      </ChevronHover>
    </>
  ) : (
    icon
  );
  const leading =
    open && expandable ? (
      <DshIconChevronUpOutline className={chevronClassName} />
    ) : (
      collapsedLeading
    );
  return (
    <DisclosureRoot className={className} data-open={open || undefined}>
      <DisclosureHeader data-disclosure-header data-has-accessory={headerAccessory ? true : undefined}>
        <DisclosureTitleRow
          className={rowClassName}
          data-disclosure-row
          data-expandable={rowExpands || undefined}
          role={rowExpands ? 'button' : undefined}
          tabIndex={rowExpands ? 0 : undefined}
          aria-expanded={rowExpands ? open : undefined}
          onClick={rowExpands ? onToggle : undefined}
          onKeyDown={rowExpands ? toggleFromKeyboard : undefined}
        >
          {expandable && !rowExpands ? (
            <LeadingButton
              type="button"
              className={leadingClassName}
              aria-label={title}
              aria-expanded={open}
              onClick={toggleFromLeading}
            >
              {leading}
            </LeadingButton>
          ) : (
            <LeadingBox className={leadingClassName}>{leading}</LeadingBox>
          )}
          <DshTextShimmer active={running} className={contentClassName} contentClassName={contentLayoutClassName}>
            <DshTextShimmer className={titleClassName}>
              <DisclosureTitle>{title}</DisclosureTitle>
            </DshTextShimmer>
            {keepContentWhenOpen || !open ? collapsedContent : null}
          </DshTextShimmer>
        </DisclosureTitleRow>
        {headerAccessory}
      </DisclosureHeader>
      {open ? children : null}
    </DisclosureRoot>
  );
});
