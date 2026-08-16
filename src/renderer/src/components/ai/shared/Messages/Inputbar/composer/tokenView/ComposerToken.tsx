import { Tooltip, Popover } from 'antd';
import {
  getQuoteTooltipContent,
  QUOTE_TOOLTIP_BODY_CLASS_NAME,
  QUOTE_TOOLTIP_CONTENT_CLASS_NAME,
} from '../quoteToken';
import { Boxes, Bot, FileText, Folder, Link2, MessagesSquare, TextQuote, ToolCase, User, X } from 'lucide-react';
import {
  type ComponentType,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type MouseEventHandler,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';


import type { ChatInputTokenKind, ChatTokenView } from '../chatTokenView';
import { parseComposerLink } from '../linkToken';
import { type FileTokenPresentation, getFileTokenPresentation } from './fileTokenPresentation';

// info cn 工具函数：拼接 className
function cn(...classes: (string | boolean | undefined | null)[]): string {
  return classes.filter(Boolean).join(' ');
}

// info 文件类型常量
const FILE_TYPE = {
  IMAGE: 'image',
  DOCUMENT: 'document',
  TEXT: 'text',
} as const;

// info 粘贴文本标记常量
const COMPOSER_FILE_KIND = {
  PASTED_TEXT: 'pastedText',
} as const;

// info 文件种类类型
type ComposerFileKind = string;

// info 格式化文件大小
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

// info 简化的附件接口
interface ComposerAttachmentLike {
  ext?: string;
  type?: string;
  path?: string;
  size?: number;
  name?: string;
  origin_name?: string;
  composerFileKind?: ComposerFileKind;
}

// info file:// URL 转路径
function fileUrlToPath(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') {
      return decodeURIComponent(parsed.pathname);
    }
    return url;
  } catch {
    return url;
  }
}

// info 花括号变量图标 SVG 组件
function BracesVariableIcon({ className }: { className?: string }): ReactNode {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={className}>
      <path
        fill="currentColor"
        d="M3.5 5.75A2.75 2.75 0 0 1 6.25 3a.75.75 0 0 1 0 1.5C5.56 4.5 5 5.06 5 5.75v4.309c0 .744-.3 1.437-.802 1.941A2.75 2.75 0 0 1 5 13.941v4.309c0 .69.56 1.25 1.25 1.25a.75.75 0 0 1 0 1.5a2.75 2.75 0 0 1-2.75-2.75v-4.308a1.25 1.25 0 0 0-.855-1.186l-.132-.045a.75.75 0 0 1 0-1.422l.132-.045c.51-.17.855-.647.855-1.185zm17 0A2.75 2.75 0 0 0 17.75 3a.75.75 0 0 0 0 1.5c.69 0 1.25.56 1.25 1.25v4.309c0 .744.3 1.437.802 1.941A2.75 2.75 0 0 0 19 13.941v4.309c0 .69-.56 1.25-1.25 1.25a.75.75 0 0 0 0 1.5a2.75 2.75 0 0 0 2.75-2.75v-4.308c0-.539.344-1.016.855-1.186l.132-.045a.75.75 0 0 0 0-1.422l-.132-.045a1.25 1.25 0 0 1-.855-1.185zM9.092 7.04a.75.75 0 1 0-1.184.92L11.05 12l-3.142 4.04a.75.75 0 0 0 1.184.92L12 13.223l2.908 3.739a.75.75 0 0 0 1.184-.921L12.95 12l3.142-4.04a.75.75 0 0 0-1.184-.92L12 10.778z"
      />
    </svg>
  );
}

// info 网站 Favicon 图标组件（优先加载真实站点图标，加载失败回退到首字母占位）
function Favicon({
  hostname,
  alt,
}: {
  hostname: string;
  alt: string;
}): ReactNode {
  const [loadFailed, setLoadFailed] = useState(false);
  const handleFaviconError = useCallback(() => setLoadFailed(true), []);

  // info 加载失败时回退到首字母占位
  if (loadFailed) {
    return (
      <span className="inline-flex h-4 w-4 items-center justify-center rounded-[4px] bg-primary/15 font-bold text-[10px] text-primary">
        {hostname.charAt(0).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={`https://${hostname}/favicon.ico`}
      alt={alt}
      loading="lazy"
      onError={handleFaviconError}
      className="inline-flex h-4 w-4 items-center justify-center rounded-[4px] object-contain"
    />
  );
}

// info 样式常量
const tokenIconClassName = 'size-[1em] shrink-0 text-current opacity-80';
const tokenRemoveIconClassName = 'size-[0.95em] shrink-0 text-current';
const TOKEN_POPOVER_OPEN_DELAY_MS = 120;
const TOKEN_POPOVER_CLOSE_DELAY_MS = 160;
const TOKEN_TOOLTIP_DELAY_MS = 300;
type TokenPopoverOpenReason = 'keyboard' | 'pointer';
const tokenPreviewHeaderClassName =
  'flex h-20 items-center justify-center border-border-subtle border-b bg-[repeating-linear-gradient(135deg,var(--border-subtle)_0,var(--border-subtle)_1px,transparent_1px,transparent_8px)] bg-muted';
const pastedTextPreviewCache = new Map<string, Promise<string>>();

// info 各类型 Token 的默认图标
const tokenIconByKind: Record<ChatInputTokenKind, ReactNode> = {
  skill: <ToolCase className={tokenIconClassName} />,
  link: <Link2 className={tokenIconClassName} />,
  file: <FileText className={tokenIconClassName} />,
  folder: <Folder className={tokenIconClassName} />,
  knowledge: <Boxes className={tokenIconClassName} />,
  reference: <MessagesSquare className={tokenIconClassName} />,
  quote: <TextQuote className={tokenIconClassName} />,
  promptVariable: <BracesVariableIcon className={tokenIconClassName} />,
  model: <Bot className={tokenIconClassName} />,
  agent: <User className={tokenIconClassName} />,
};

// info 阻止 Token 上的事件冒泡
function stopTokenActionEvent(event: ReactMouseEvent<HTMLElement>): void {
  event.preventDefault();
  event.stopPropagation();
}

// info Composer Token 组件 Props
export interface ComposerTokenProps {
  token: ChatTokenView;
  readOnly?: boolean;
  readOnlyFilePreview?: ReadOnlyComposerFileTokenPreview;
  selected?: boolean;
  className?: string;
  children?: ReactNode;
  maxWidthClassName?: string;
  onMouseDown?: MouseEventHandler<HTMLSpanElement>;
  onRemove?: () => void;
  removeLabel?: string;
}

// info 只读文件 Token 预览
export interface ReadOnlyComposerFileTokenPreview {
  url?: string;
  mediaType?: string;
  composerFileKind?: ComposerFileKind;
}

// info 文件 Token 组件 Props
interface FileComposerTokenProps extends ComposerTokenProps {
  imageIconPreview?: boolean;
  tooltipActions?: ReactNode;
}

// info 活跃 Token 组件 Props
interface ActiveComposerTokenProps extends ComposerTokenProps {
  icon: ReactNode;
  colorClassName?: string;
  interactionProps?: {
    role: 'link';
    tabIndex: number;
    'aria-label': string;
    onClick: MouseEventHandler<HTMLSpanElement>;
    onKeyDown: (event: ReactKeyboardEvent<HTMLSpanElement>) => void;
  };
}

// info 内联 Token 移除按钮
function InlineTokenRemoveButton({
  label,
  onRemove,
  className,
  iconClassName,
}: {
  label: string;
  onRemove: () => void;
  className?: string;
  iconClassName?: string;
}): ReactNode {
  const handleRemove = (event: ReactMouseEvent<HTMLButtonElement>) => {
    stopTokenActionEvent(event);
    onRemove();
  };

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-composer-token-remove=""
      className={cn(
        'pointer-events-none absolute inset-0 inline-flex items-center justify-center border-0 bg-transparent p-0 text-current leading-none opacity-0 outline-none transition-opacity',
        'hover:opacity-100',
        'focus-visible:pointer-events-auto focus-visible:opacity-100',
        'group-focus-within/composer-token:pointer-events-auto group-focus-within/composer-token:opacity-100 group-hover/composer-token:pointer-events-auto group-hover/composer-token:opacity-100',
        className,
      )}
      onMouseDown={stopTokenActionEvent}
      onClick={handleRemove}
      onKeyDown={(event) => event.stopPropagation()}>
      <X className={cn(tokenRemoveIconClassName, iconClassName)} aria-hidden />
    </button>
  );
}

// info 内联 Token 图标插槽
function InlineTokenIconSlot({
  icon,
  removeLabel,
  onRemove,
  slotClassName,
  removeButtonClassName,
  removeIconClassName,
}: {
  icon: ReactNode;
  removeLabel?: string;
  onRemove?: () => void;
  slotClassName?: string;
  removeButtonClassName?: string;
  removeIconClassName?: string;
}): ReactNode {
  if (!onRemove) return icon;

  return (
    <span className={cn('relative inline-flex shrink-0', slotClassName)}>
      <span className="inline-flex shrink-0 transition-opacity group-focus-within/composer-token:opacity-0 group-hover/composer-token:opacity-0">
        {icon}
      </span>
      <InlineTokenRemoveButton
        label={removeLabel ?? 'Remove'}
        onRemove={onRemove}
        className={removeButtonClassName}
        iconClassName={removeIconClassName}
      />
    </span>
  );
}

// info 文件 Token 图片图标
function FileTokenImageIcon({ previewUrl, fallbackIcon }: { previewUrl?: string; fallbackIcon: ReactNode }): ReactNode {
  const [failedPreviewUrl, setFailedPreviewUrl] = useState<string>();
  if (!previewUrl || previewUrl === failedPreviewUrl) return fallbackIcon;

  return (
    <img
      src={previewUrl}
      alt=""
      aria-hidden
      draggable={false}
      className="block size-4.5! shrink-0 object-cover"
      data-file-token-icon-thumbnail=""
      onError={() => setFailedPreviewUrl(previewUrl)}
    />
  );
}

// info 判断是否为 SVG 文件
function isSvgFile(file: ComposerAttachmentLike | undefined, label: string): boolean {
  const extension = file?.ext || label.match(/\.[^.]+$/)?.[0] || '';
  return extension.replace(/^\./, '').toLowerCase() === 'svg';
}

// info 渲染活跃 Token 元素
function renderActiveComposerTokenElement({
  token,
  readOnly = false,
  selected = false,
  className,
  children,
  maxWidthClassName = 'max-w-[calc(100%_-_0.25rem)]',
  onMouseDown,
  onRemove,
  removeLabel,
  icon,
  colorClassName = 'text-primary',
  interactionProps,
}: ActiveComposerTokenProps): ReactNode {
  const title = token.kind === 'quote' ? undefined : (token.description ?? token.promptText ?? token.label);

  return (
    <span
      className={cn(
        'group/composer-token mx-0.5 inline-flex select-none items-baseline gap-1 align-baseline leading-[inherit]',
        maxWidthClassName,
        colorClassName,
        readOnly && 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        selected && 'text-primary underline decoration-primary/40 underline-offset-2',
        className,
      )}
      title={title}
      data-composer-token-kind={token.kind}
      onMouseDown={onMouseDown}
      {...interactionProps}>
      <span className="inline-flex shrink-0 translate-y-[0.08em] items-baseline text-current leading-[inherit]">
        <InlineTokenIconSlot
          icon={token.icon ? token.icon : icon}
          removeLabel={removeLabel}
          onRemove={onRemove}
          removeButtonClassName="size-[1em] rounded-[4px]"
        />
      </span>
      {children ?? <span className="min-w-0 truncate">{token.label}</span>}
    </span>
  );
}

// info 活跃 Token 组件
function ActiveComposerToken(props: ActiveComposerTokenProps): ReactNode {
  return renderActiveComposerTokenElement(props);
}

// info 技能 Token 组件
export function SkillComposerToken(props: ComposerTokenProps): ReactNode {
  return renderActiveComposerTokenElement({
    ...props,
    icon: tokenIconByKind.skill,
  });
}

// info 链接 Token 组件
export function LinkComposerToken(props: ComposerTokenProps): ReactNode {
  const link = parseComposerLink(props.token.promptText ?? props.token.description);
  if (!link) {
    return renderActiveComposerTokenElement({
      ...props,
      icon: tokenIconByKind.link,
    });
  }

  const openLink = () => {
    window.open(link.url, '_blank', 'noopener,noreferrer');
  };
  const handleClick: MouseEventHandler<HTMLSpanElement> = (event) => {
    stopTokenActionEvent(event);
    openLink();
  };
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    openLink();
  };

  return renderActiveComposerTokenElement({
    ...props,
    className: cn(
      'cursor-pointer rounded-[4px] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
      props.className,
    ),
    icon: props.readOnly ? (
      <span
        className="inline-flex size-[1em] shrink-0 items-center justify-center overflow-hidden rounded-[4px] [&>img]:block [&>img]:size-full! [&>img]:object-contain [&>span]:size-full!"
        data-composer-link-favicon="">
        <Favicon hostname={link.hostname} alt="" />
      </span>
    ) : (
      tokenIconByKind.link
    ),
    children: <span className="min-w-0 truncate">{link.label}</span>,
    interactionProps: {
      role: 'link',
      tabIndex: 0,
      'aria-label': link.url,
      onClick: handleClick,
      onKeyDown: handleKeyDown,
    },
  });
}

// info 判断值是否为附件对象
function isComposerAttachment(value: unknown): value is ComposerAttachmentLike {
  return typeof value === 'object' && value !== null;
}

// info 判断是否应显示文件 Token 弹出层
function shouldShowFileTokenPopover(file: ComposerAttachmentLike | undefined): boolean {
  return file?.type === FILE_TYPE.IMAGE || file?.composerFileKind === COMPOSER_FILE_KIND.PASTED_TEXT;
}

// info 读取粘贴文本预览（简化版）
function readPastedTextPreview(path: string): Promise<string> {
  let request = pastedTextPreviewCache.get(path);
  if (!request) {
    request = Promise.resolve('').catch(() => {
      pastedTextPreviewCache.delete(path);
      return '';
    });
    pastedTextPreviewCache.set(path, request);
  }
  return request;
}

// info 获取只读文件预览路径
function getReadOnlyFilePreviewPath(
  readOnlyFilePreview: ReadOnlyComposerFileTokenPreview | undefined,
): string | undefined {
  if (!readOnlyFilePreview?.url) return undefined;

  try {
    return fileUrlToPath(readOnlyFilePreview.url);
  } catch {
    return undefined;
  }
}

// info 获取粘贴文本预览路径
function getPastedTextPreviewPath(
  file: ComposerAttachmentLike | undefined,
  readOnlyFilePreview: ReadOnlyComposerFileTokenPreview | undefined,
): string | undefined {
  return getReadOnlyFilePreviewPath(readOnlyFilePreview) ?? file?.path;
}

// info Token 路径 Tooltip 内容
function TokenPathTooltipContent({ path, sizeLabel }: { path: string; sizeLabel?: string }): ReactNode {
  return (
    <span className="inline-flex max-w-full items-start gap-2.5 text-left" data-token-path-tooltip="">
      <span className="min-w-0 break-all" data-token-path="">
        {path}
      </span>
      {sizeLabel && (
        <span className="shrink-0 text-neutral-300" data-token-size="">
          {sizeLabel}
        </span>
      )}
    </span>
  );
}

// info 粘贴文本 Token 预览卡片
function PastedTextTokenPreviewCard({
  file,
  readOnlyFilePreview,
  secondaryAction,
}: {
  file: ComposerAttachmentLike | undefined;
  readOnlyFilePreview?: ReadOnlyComposerFileTokenPreview;
  secondaryAction?: ReactNode;
}): ReactNode {
  const [previewText, setPreviewText] = useState('');
  const previewPath = getPastedTextPreviewPath(file, readOnlyFilePreview);

  useEffect(() => {
    if (!previewPath) return;

    let disposed = false;
    void readPastedTextPreview(previewPath)
      .then((text) => {
        if (!disposed) setPreviewText(text);
      })
      .catch(() => {
        if (!disposed) setPreviewText('');
      });

    return () => {
      disposed = true;
    };
  }, [previewPath]);

  return (
    <div className="w-80 overflow-hidden text-left">
      <div className="max-h-44 min-h-24 overflow-x-hidden bg-muted/50" data-file-token-text-scrollbar="">
        <pre className="m-0 whitespace-pre-wrap break-words p-3 font-[inherit] text-popover-foreground text-xs leading-5">
          {previewText}
        </pre>
      </div>
      {secondaryAction && (
        <div className="flex justify-end border-border-subtle border-t p-2" data-file-token-actions="">
          {secondaryAction}
        </div>
      )}
    </div>
  );
}

// info 文件 Token 预览卡片
function FileTokenPreviewCard({
  file,
  label,
  presentation,
  readOnlyFilePreview,
  secondaryAction,
}: {
  file: ComposerAttachmentLike | undefined;
  label: string;
  presentation: FileTokenPresentation;
  readOnlyFilePreview?: ReadOnlyComposerFileTokenPreview;
  secondaryAction?: ReactNode;
}): ReactNode {
  const sizeLabel = typeof file?.size === 'number' ? formatFileSize(file.size) : undefined;
  const hasActions = Boolean(secondaryAction);
  const [failedPreviewUrl, setFailedPreviewUrl] = useState<string>();
  const hasFailedPreview = Boolean(presentation.previewUrl && presentation.previewUrl === failedPreviewUrl);
  const previewUrl = hasFailedPreview ? undefined : presentation.previewUrl;

  if (file?.composerFileKind === COMPOSER_FILE_KIND.PASTED_TEXT) {
    return (
      <PastedTextTokenPreviewCard
        file={file}
        readOnlyFilePreview={readOnlyFilePreview}
        secondaryAction={secondaryAction}
      />
    );
  }

  if (previewUrl) {
    return (
      <div className="flex max-h-48 max-w-60 overflow-hidden bg-muted text-left" data-file-token-image-preview="">
        <img
          src={previewUrl}
          alt={label}
          className="block max-h-48 max-w-60 object-contain"
          onError={() => setFailedPreviewUrl(previewUrl)}
        />
      </div>
    );
  }

  if (hasFailedPreview) {
    return (
      <div
        className="bg-muted px-5 py-4 text-center text-muted-foreground text-sm"
        data-file-token-image-preview-error="">
        {'图片预览失败'}
      </div>
    );
  }

  return (
    <div className="w-72 overflow-hidden text-left">
      <div className={tokenPreviewHeaderClassName}>
        <span
          className={cn(
            'inline-flex size-12 items-center justify-center rounded-xl bg-background',
            presentation.iconClassName,
          )}>
          {presentation.previewIcon}
        </span>
      </div>
      <div className="space-y-2.5 p-3">
        <div
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1"
          data-file-token-actions={hasActions ? '' : undefined}>
          <div className="flex h-6 min-w-0 items-center">
            <span className="truncate font-semibold text-popover-foreground text-sm leading-5">{label}</span>
          </div>
          <div className="flex min-h-4 min-w-0 items-center gap-1.5 text-muted-foreground text-xs leading-4">
            <span className="shrink-0 font-medium uppercase">{presentation.typeLabel}</span>
            {sizeLabel && (
              <>
                <span className="text-foreground-tertiary">·</span>
                <span className="shrink-0">{sizeLabel}</span>
              </>
            )}
          </div>
          {secondaryAction && (
            <div className="flex min-h-4 shrink-0 items-center justify-end" onMouseDown={stopTokenActionEvent}>
              {secondaryAction}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// info Composer Token 悬停 Popover 属性
interface ComposerTokenHoverPopoverProps {
  trigger: ReactNode;
  content: ReactNode | ((controls: { closePopover: () => void }) => ReactNode);
  ariaLabel: string;
  contentClassName?: string;
}

// info Composer Token 悬停 Popover 组件
function ComposerTokenHoverPopover({
  trigger,
  content,
  ariaLabel,
  contentClassName,
}: ComposerTokenHoverPopoverProps): ReactNode {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const popoverOpenReasonRef = useRef<TokenPopoverOpenReason>('pointer');

  const clearOpenTimer = useCallback(() => {
    if (openTimerRef.current === null) return;
    window.clearTimeout(openTimerRef.current);
    openTimerRef.current = null;
  }, []);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current === null) return;
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
  }, []);

  const openPopover = useCallback(
    (reason: TokenPopoverOpenReason = 'pointer') => {
      popoverOpenReasonRef.current = reason;
      clearOpenTimer();
      clearCloseTimer();
      setPopoverOpen(true);
    },
    [clearCloseTimer, clearOpenTimer],
  );

  const closePopover = useCallback(() => {
    clearOpenTimer();
    clearCloseTimer();
    setPopoverOpen(false);
  }, [clearCloseTimer, clearOpenTimer]);

  const openPointerPopover = useCallback(() => {
    openPopover('pointer');
  }, [openPopover]);

  const scheduleOpenPopover = useCallback(() => {
    clearCloseTimer();
    if (popoverOpen || openTimerRef.current !== null) return;
    popoverOpenReasonRef.current = 'pointer';

    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setPopoverOpen(true);
    }, TOKEN_POPOVER_OPEN_DELAY_MS);
  }, [clearCloseTimer, popoverOpen]);

  const scheduleClosePopover = useCallback(() => {
    clearOpenTimer();
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setPopoverOpen(false);
      closeTimerRef.current = null;
    }, TOKEN_POPOVER_CLOSE_DELAY_MS);
  }, [clearCloseTimer, clearOpenTimer]);

  const markPointerOpenReason = useCallback(() => {
    popoverOpenReasonRef.current = 'pointer';
  }, []);

  const handlePopoverOpenChange = useCallback(
    (open: boolean) => {
      if (open && popoverOpenReasonRef.current !== 'keyboard') {
        popoverOpenReasonRef.current = 'pointer';
      }
      clearOpenTimer();
      clearCloseTimer();
      setPopoverOpen(open);
    },
    [clearCloseTimer, clearOpenTimer],
  );

  const isFocusWithinPopover = useCallback((target: EventTarget | null) => {
    if (!(target instanceof Node)) return false;
    return Boolean(triggerRef.current?.contains(target) || contentRef.current?.contains(target));
  }, []);

  const handleTriggerBlur = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      if (isFocusWithinPopover(event.relatedTarget)) return;
      scheduleClosePopover();
    },
    [isFocusWithinPopover, scheduleClosePopover],
  );

  const handleContentBlur = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      if (isFocusWithinPopover(event.relatedTarget)) return;
      scheduleClosePopover();
    },
    [isFocusWithinPopover, scheduleClosePopover],
  );

  const handleTriggerKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if ((event.target as HTMLElement | null)?.closest('[data-composer-token-remove]')) return;

      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        openPopover('keyboard');
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closePopover();
      }
    },
    [closePopover, openPopover],
  );

  useEffect(
    () => () => {
      clearOpenTimer();
      clearCloseTimer();
    },
    [clearCloseTimer, clearOpenTimer],
  );

  const tokenElement = (
    <span
      ref={triggerRef}
      className="group inline align-baseline outline-none"
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      onMouseEnter={scheduleOpenPopover}
      onMouseLeave={scheduleClosePopover}
      onMouseMove={scheduleOpenPopover}
      onPointerDown={markPointerOpenReason}
      onBlur={handleTriggerBlur}
      onKeyDownCapture={handleTriggerKeyDown}>
      {trigger}
    </span>
  );

  const popoverContent =
    typeof content === 'function' ? content({ closePopover }) : content;

  return (
    <Popover
      open={popoverOpen}
      onOpenChange={handlePopoverOpenChange}
      content={
        <div
          ref={contentRef}
          className={cn('w-fit max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl p-0 shadow-xl', contentClassName)}
          onMouseEnter={openPointerPopover}
          onMouseLeave={scheduleClosePopover}
          onFocus={clearCloseTimer}
          onBlur={handleContentBlur}>
          {popoverContent}
        </div>
      }
      placement="topLeft"
      trigger="click"
      overlayStyle={{ padding: 0 }}>
      {tokenElement}
    </Popover>
  );
}

// info 文件 Token 组件
export function FileComposerToken(props: FileComposerTokenProps): ReactNode {
  const { imageIconPreview = false, onRemove, removeLabel: removeLabelProp, tooltipActions } = props;
  const tokenFile = isComposerAttachment(props.token.payload) ? props.token.payload : undefined;
  const previewFileType = props.readOnlyFilePreview?.mediaType?.startsWith('image/') ? FILE_TYPE.IMAGE : undefined;
  const file = props.readOnlyFilePreview
    ? ({
        ...tokenFile,
        ...(!tokenFile?.type && previewFileType && { type: previewFileType }),
        ...(props.readOnlyFilePreview.composerFileKind && {
          composerFileKind: props.readOnlyFilePreview.composerFileKind,
        }),
      } as ComposerAttachmentLike)
    : tokenFile;
  const label = file?.origin_name || file?.name || props.token.label;
  const imagePreviewUrl = props.readOnlyFilePreview?.mediaType?.startsWith('image/')
    ? props.readOnlyFilePreview.url
    : undefined;
  const presentation = getFileTokenPresentation(file, label, imagePreviewUrl);
  const title = props.token.description ?? props.token.promptText ?? label;
  const accessibleTitle = props.readOnly ? label : title;
  const removeLabel = removeLabelProp ?? 'Remove';
  const shouldShowPopover =
    shouldShowFileTokenPopover(file) && (!props.readOnly || Boolean(props.readOnlyFilePreview?.url));
  const pathTooltipPath = props.readOnly ? getReadOnlyFilePreviewPath(props.readOnlyFilePreview) : file?.path;
  const shouldShowPathTooltip = Boolean(pathTooltipPath) && !shouldShowFileTokenPopover(file);
  const shouldUseNeutralImageIcon = imageIconPreview && presentation.variant === 'image';
  const tokenIcon = props.token.icon ? (
    props.token.icon
  ) : shouldUseNeutralImageIcon && !isSvgFile(file, label) ? (
    <FileTokenImageIcon previewUrl={presentation.previewUrl} fallbackIcon={presentation.icon} />
  ) : (
    presentation.icon
  );

  const chipElement = (
    <span
      className={cn(
        'group/composer-token mx-0.5 my-0.5 inline-flex h-6 max-w-[calc(100%_-_0.25rem)] select-none items-center gap-1 overflow-hidden rounded-md border px-1.5 align-middle font-medium text-foreground text-xs leading-[inherit] transition-[color,box-shadow,border-color]',
        'group-focus-visible:ring-[3px] group-focus-visible:ring-ring/50 group-data-[state=open]:ring-1 group-data-[state=open]:ring-ring/50',
        props.readOnly && 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        presentation.containerClassName,
        props.selected && 'border-primary ring-1 ring-ring',
        props.className,
      )}
      title={props.readOnly || shouldShowPathTooltip ? undefined : title}
      data-composer-token-kind={props.token.kind}
      data-file-token-variant={presentation.variant}
      onMouseDown={props.onMouseDown}>
      <span
        className={cn(
          'inline-flex size-4.5 shrink-0 items-center justify-center overflow-hidden rounded-[5px] border-0 leading-none',
          shouldUseNeutralImageIcon ? 'bg-accent text-muted-foreground' : presentation.iconClassName,
        )}
        data-file-token-icon={presentation.variant}>
        <InlineTokenIconSlot
          icon={tokenIcon}
          removeLabel={removeLabel}
          onRemove={onRemove}
          slotClassName="size-full items-center justify-center"
          removeButtonClassName="size-full rounded-[5px] bg-muted text-foreground"
          removeIconClassName="size-3"
        />
      </span>
      {props.children ?? (
        <span className={cn('whitespace-nowrap! min-w-0 max-w-full truncate break-normal', props.maxWidthClassName)}>
          {label}
        </span>
      )}
    </span>
  );

  if (pathTooltipPath && shouldShowPathTooltip) {
    const sizeLabel = typeof file?.size === 'number' ? formatFileSize(file.size) : undefined;
    const tooltipContent = <TokenPathTooltipContent path={pathTooltipPath} sizeLabel={sizeLabel} />;

    return (
      <Tooltip
        title={tooltipContent}
        placement="top"
        mouseEnterDelay={TOKEN_TOOLTIP_DELAY_MS / 1000}>
        {chipElement}
      </Tooltip>
    );
  }

  if (props.readOnly && !shouldShowPopover) {
    const sizeLabel = typeof file?.size === 'number' ? formatFileSize(file.size) : undefined;
    const detail = [presentation.typeLabel, sizeLabel].filter(Boolean).join(' · ');

    return (
      <Tooltip
        title={<TokenPathTooltipContent path={label} sizeLabel={detail} />}
        placement="top"
        mouseEnterDelay={TOKEN_TOOLTIP_DELAY_MS / 1000}>
        {chipElement}
      </Tooltip>
    );
  }

  if (!shouldShowPopover) return chipElement;

  return (
    <ComposerTokenHoverPopover
      trigger={chipElement}
      ariaLabel={accessibleTitle}
      contentClassName={presentation.previewUrl ? 'rounded-lg border-0 bg-transparent' : undefined}
      content={
        <FileTokenPreviewCard
          file={file}
          label={label}
          presentation={presentation}
          readOnlyFilePreview={props.readOnlyFilePreview}
          secondaryAction={tooltipActions}
        />
      }
    />
  );
}

// info 文件夹 Token 组件
export function FolderComposerToken(props: ComposerTokenProps): ReactNode {
  const title = props.token.promptText ?? props.token.description ?? props.token.label;
  const path = props.token.promptText ?? props.token.description;
  const removeLabel = props.removeLabel ?? 'Remove';

  const chipElement = (
    <span
      className={cn(
        'group/composer-token mx-0.5 my-0.5 inline-flex h-6 max-w-[calc(100%_-_0.25rem)] select-none items-center gap-1 overflow-hidden rounded-md border px-1.5 align-baseline font-medium text-foreground text-xs leading-[inherit] transition-[color,box-shadow,border-color]',
        'group-focus-visible:ring-[3px] group-focus-visible:ring-ring/50',
        props.readOnly && 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        'border-border bg-background hover:bg-accent',
        props.selected && 'border-primary ring-1 ring-ring',
        props.className,
      )}
      title={path ? undefined : title}
      data-composer-token-kind={props.token.kind}
      onMouseDown={props.onMouseDown}>
      <span
        className="inline-flex size-4.5 shrink-0 items-center justify-center rounded-[5px] border-0 bg-accent text-muted-foreground leading-none"
        data-folder-token-icon="">
        <InlineTokenIconSlot
          icon={props.token.icon ? props.token.icon : <Folder className={tokenIconClassName} aria-hidden />}
          removeLabel={removeLabel}
          onRemove={props.onRemove}
          removeButtonClassName="size-full rounded-[5px]"
          removeIconClassName="size-3"
        />
      </span>
      {props.children ?? (
        <span className={cn('whitespace-nowrap! min-w-0 max-w-full truncate break-normal', props.maxWidthClassName)}>
          {props.token.label}
        </span>
      )}
    </span>
  );

  if (!path) return chipElement;

  return (
    <Tooltip
      title={<TokenPathTooltipContent path={path} />}
      placement="top"
      mouseEnterDelay={0.3}>
      {chipElement}
    </Tooltip>
  );
}

// info 知识库 Token 组件
export function KnowledgeComposerToken(props: ComposerTokenProps): ReactNode {
  return renderActiveComposerTokenElement({
    ...props,
    icon: tokenIconByKind.knowledge,
  });
}

// info 引用 Token 组件
export function ReferenceComposerToken(props: ComposerTokenProps): ReactNode {
  return renderActiveComposerTokenElement({
    ...props,
    icon: tokenIconByKind.reference,
  });
}

// info 引用文本 Token 组件
export function QuoteComposerToken(props: ComposerTokenProps): ReactNode {
  const quoteTooltipContent = getQuoteTooltipContent(props.token.description, props.token.promptText);
  const tokenElement = renderActiveComposerTokenElement({ ...props, icon: tokenIconByKind.quote });

  if (!quoteTooltipContent) return tokenElement;

  return (
    <Tooltip
      title={<div className={QUOTE_TOOLTIP_BODY_CLASS_NAME}>{quoteTooltipContent}</div>}
      placement="top"
      mouseEnterDelay={0.3}
      overlayClassName={QUOTE_TOOLTIP_CONTENT_CLASS_NAME}>
      {tokenElement}
    </Tooltip>
  );
}

// info 提示变量 Token 组件
export function PromptVariableComposerToken(props: ComposerTokenProps): ReactNode {
  return <ActiveComposerToken {...props} icon={tokenIconByKind.promptVariable} colorClassName="text-info" />;
}

// info 各类型 Token 的组件映射
export const composerInputTokenComponentByKind = {
  skill: SkillComposerToken,
  link: LinkComposerToken,
  file: FileComposerToken,
  folder: FolderComposerToken,
  knowledge: KnowledgeComposerToken,
  reference: ReferenceComposerToken,
  quote: QuoteComposerToken,
  promptVariable: PromptVariableComposerToken,
  model: SkillComposerToken,
  agent: SkillComposerToken,
} satisfies Record<ChatInputTokenKind, ComponentType<ComposerTokenProps>>;

// info 通用 Composer Token 组件（根据 kind 自动选择渲染组件）
export function ComposerToken(props: ComposerTokenProps): ReactNode {
  const TokenComponent = composerInputTokenComponentByKind[props.token.kind];
  return <TokenComponent {...props} />;
}