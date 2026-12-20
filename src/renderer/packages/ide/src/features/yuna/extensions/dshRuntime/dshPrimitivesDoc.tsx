/**
 * dshPrimitivesDoc — 宿主补齐的文档类 DSH primitives（渲染层）。
 *
 * 覆盖已安装官方客户端 bundle 实际消费、此前由占位降级为空渲染的组件：
 * ZoomControls、FileTypeIcon、TerminalBlock。视觉使用宿主主题令牌。
 */
import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState,
  type ReactElement, type Ref,
} from 'react';
import styled from 'styled-components';

import { DshIconChevronDownOutline } from './dshPrimitivesIconsCua';
import { DshIconPlusOutlineRegular } from './dshPrimitivesIconsArtwork';
import { DshStateDot } from './dshPrimitivesExtra';

/** 文档缩放固定档位（官方 DOCUMENT_ZOOM 同值） */
export const DOCUMENT_ZOOM = { minimum: 0.25, maximum: 4, step: 0.25, presets: [0.25, 0.5, 1, 1.5, 2] } as const;

/** 缩放控件文案 */
export interface DshDocumentZoomLabels {
  readonly controls: string;
  readonly menu: string;
  readonly out: string;
  readonly into: string;
  readonly value: (percent: number) => string;
}

/** 缩放控件命令句柄 */
export interface DshZoomControlsHandle {
  /** 显示一次临时缩放比例（直到 zoom 属性变化） */
  showZoom: (zoom: number) => void;
}

/** 按档位步进计算下一个缩放比例 */
function steppedZoom(zoom: number, direction: -1 | 1): number {
  const step = direction === -1
    ? Math.ceil(zoom / DOCUMENT_ZOOM.step) - 1
    : Math.floor(zoom / DOCUMENT_ZOOM.step) + 1;
  return Math.min(DOCUMENT_ZOOM.maximum, Math.max(DOCUMENT_ZOOM.minimum, step * DOCUMENT_ZOOM.step));
}

/** 缩放工具条 */
const ZoomBar = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-2, 6px);
  background: var(--void-bg-1);
`;

/** 缩放按钮 */
const ZoomButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  height: 24px;
  min-width: 24px;
  padding: 0 4px;
  border: 0;
  border-radius: var(--void-radius-2, 6px);
  background: transparent;
  color: var(--void-fg-2);
  font-size: 12px;
  cursor: pointer;
  &:hover:not(:disabled) {
    background: var(--void-bg-2);
  }
  &:disabled {
    opacity: 0.4;
    cursor: default;
  }
`;

/** 预设菜单容器 */
const ZoomMenu = styled.div`
  position: absolute;
  bottom: calc(100% + 4px);
  left: 0;
  z-index: 10;
  display: flex;
  flex-direction: column;
  min-width: 96px;
  padding: 4px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-2, 6px);
  background: var(--void-bg-1);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
`;

/** 缩放控件 props（官方属性面） */
export interface DshZoomControlsProps {
  /** 已提交的缩放比例 */
  readonly zoom: number;
  /** 可选适配项 */
  readonly fit?: { readonly label: string; readonly selected: boolean; readonly onSelect: () => void };
  /** 布局类名 */
  readonly className?: string;
  /** 本地化文案 */
  readonly labels: DshDocumentZoomLabels;
  /** 是否可见 */
  readonly visible: boolean;
  /** 缩放回调 */
  readonly onZoom: (zoom: number) => void;
  /** 活动态变化回调（悬停/聚焦/菜单展开） */
  readonly onActiveChange: (active: boolean) => void;
}

/** 缩放控件内部实现 */
function ZoomControlsInner(props: DshZoomControlsProps, ref: Ref<DshZoomControlsHandle>): ReactElement {
  const { zoom, fit, className, labels, visible, onZoom, onActiveChange } = props;
  /** 临时缩放比例（手势期间显示） */
  const [transient, setTransient] = useState<number>();
  /** 菜单是否展开 */
  const [open, setOpen] = useState(false);
  /** 悬停态 */
  const [hovered, setHovered] = useState(false);
  /** 聚焦态 */
  const [focused, setFocused] = useState(false);
  /** 已提交比例（属性变化时清空临时比例） */
  const committedRef = useRef(zoom);
  if (committedRef.current !== zoom) {
    committedRef.current = zoom;
    if (transient !== undefined) setTransient(undefined);
  }
  /** 当前显示的比例 */
  const displayZoom = transient ?? zoom;
  useImperativeHandle(ref, () => ({ showZoom: setTransient }), []);
  useEffect(() => {
    onActiveChange(open || hovered || focused);
  }, [focused, hovered, onActiveChange, open]);
  /** 输出缩小一档 */
  const zoomOut = useCallback(() => onZoom(steppedZoom(displayZoom, -1)), [displayZoom, onZoom]);
  /** 输出放大一档 */
  const zoomIn = useCallback(() => onZoom(steppedZoom(displayZoom, 1)), [displayZoom, onZoom]);

  return (
    <ZoomBar
      role="toolbar"
      aria-label={labels.controls}
      className={className}
      data-document-zoom-controls=""
      data-document-zoom-visible={visible || undefined}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <ZoomButton type="button" aria-label={labels.out} disabled={displayZoom <= DOCUMENT_ZOOM.minimum} onClick={zoomOut}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h12" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      </ZoomButton>
      <span style={{ position: 'relative' }}>
        <ZoomButton
          type="button"
          aria-label={labels.menu}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span>{labels.value(Math.round(displayZoom * 100))}</span>
          <DshIconChevronDownOutline size={12} />
        </ZoomButton>
        {open && (
          <ZoomMenu role="menu">
            {fit !== undefined && (
              <ZoomButton
                type="button"
                role="menuitemradio"
                aria-checked={fit.selected}
                onClick={() => {
                  setOpen(false);
                  fit.onSelect();
                }}
              >
                {fit.label}
              </ZoomButton>
            )}
            {DOCUMENT_ZOOM.presets.map((preset) => (
              <ZoomButton
                key={preset}
                type="button"
                role="menuitemradio"
                aria-checked={displayZoom === preset}
                onClick={() => {
                  setOpen(false);
                  onZoom(preset);
                }}
              >
                {labels.value(preset * 100)}
              </ZoomButton>
            ))}
          </ZoomMenu>
        )}
      </span>
      <ZoomButton type="button" aria-label={labels.into} disabled={displayZoom >= DOCUMENT_ZOOM.maximum} onClick={zoomIn}>
        <DshIconPlusOutlineRegular size={14} />
      </ZoomButton>
    </ZoomBar>
  );
}

/** 缩放控件（forwardRef 暴露 showZoom） */
export const DshZoomControls = forwardRef<DshZoomControlsHandle, DshZoomControlsProps>(ZoomControlsInner);

/** 文件类别（官方 FileType 消费子集） */
export type DshFileType =
  | 'code' | 'excel' | 'folder' | 'html' | 'image' | 'markdown' | 'other' | 'pdf' | 'ppt' | 'video' | 'word';

/** 扩展名 → 类别映射 */
const FILE_TYPE_BY_EXT: Readonly<Record<string, DshFileType>> = {
  js: 'code', jsx: 'code', ts: 'code', tsx: 'code', mjs: 'code', cjs: 'code', json: 'code', py: 'code', go: 'code',
  rs: 'code', java: 'code', c: 'code', h: 'code', cpp: 'code', cs: 'code', rb: 'code', php: 'code', sh: 'code',
  yml: 'code', yaml: 'code', toml: 'code', css: 'code', scss: 'code', less: 'code', vue: 'code', svelte: 'code', sql: 'code',
  md: 'markdown', mdx: 'markdown', markdown: 'markdown',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image', bmp: 'image', ico: 'image',
  pdf: 'pdf',
  xls: 'excel', xlsx: 'excel', csv: 'excel',
  doc: 'word', docx: 'word', rtf: 'word',
  ppt: 'ppt', pptx: 'ppt',
  mp4: 'video', mov: 'video', webm: 'video', mkv: 'video', avi: 'video',
  html: 'html', htm: 'html',
};

/** 各文件类别的角标文字 */
const FILE_TYPE_BADGE: Readonly<Record<DshFileType, string>> = {
  code: '</>', excel: 'XLS', folder: '', html: 'HTML', image: 'IMG', markdown: 'MD', other: '',
  pdf: 'PDF', ppt: 'PPT', video: 'VID', word: 'DOC',
};

/** 取路径的末段文件名 */
function dshBaseName(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] ?? path;
}

/**
 * 取文件扩展名（官方 fileExtension 等价）
 *
 * @param path 文件路径或文件名
 * @returns 不带点的扩展名；无扩展名返回空串
 */
export function fileExtension(path: string): string {
  const name = dshBaseName(path);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1);
}

/**
 * 按路径分类文件类型（官方 classifyFileType 的宿主等价：扩展名口径）
 *
 * @param path 文件路径或文件名
 * @returns 文件类别
 */
export function classifyFileType(path: string): DshFileType {
  const extension = fileExtension(dshBaseName(path)).toLowerCase();
  return FILE_TYPE_BY_EXT[extension] ?? 'other';
}

/** 文件图标 props（官方属性面：path 或 kind 二选一） */
export type DshFileTypeIconProps = {
  /** 图标边长（缺省 28） */
  readonly size?: number;
  /** 布局类名 */
  readonly className?: string;
} & (
  | { readonly path: string; readonly kind?: undefined }
  | { readonly kind: DshFileType; readonly path?: undefined }
);

/**
 * 渲染文件类型图标（文件轮廓 + 类别角标）
 *
 * @param props path 或 kind、尺寸与类名
 * @returns SVG 文件图标
 */
export function DshFileTypeIcon(props: DshFileTypeIconProps): ReactElement {
  const { size = 28, className } = props;
  /** 解析后的文件类别 */
  const resolved: DshFileType = props.kind !== undefined ? props.kind : classifyFileType(props.path ?? '');
  if (resolved === 'folder') {
    return (
      <svg width={size} height={size} viewBox="0 0 28 28" className={className} aria-hidden="true">
        <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h5l2.2 2.6h9.8A2.5 2.5 0 0 1 25 10.1v10.4a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 3 20.5v-13Z" fill="var(--void-bg-2)" stroke="var(--void-border-soft)" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" className={className} data-file-type={resolved} aria-hidden="true">
      <path d="M7 2.5h9.5L23 9v16.5H7a2 2 0 0 1-2-2v-19a2 2 0 0 1 2-2Z" fill="var(--void-bg-2)" stroke="var(--void-border-soft)" strokeWidth="1.2" />
      <path d="M16.5 2.5V9H23" fill="none" stroke="var(--void-border-soft)" strokeWidth="1.2" />
      <text x="14" y="20" textAnchor="middle" fontSize="7" fontWeight="600" fill="var(--void-fg-2)">
        {FILE_TYPE_BADGE[resolved]}
      </text>
    </svg>
  );
}

/** 终端块文案（官方 TerminalBlockLabels 全集） */
export interface DshTerminalBlockLabels {
  readonly commandLine: (line: number) => string;
  readonly signal: (signal: string) => string;
  readonly exitCode: (exitCode: number) => string;
  readonly noExitCode: string;
  readonly running: string;
  readonly failed: string;
  readonly done: string;
  readonly copy: string;
  readonly copied: string;
  readonly noOutput: string;
  readonly collapseAria: string;
  readonly collapse: string;
  readonly expandAria: (hidden: number) => string;
  readonly expand: (hidden: number) => string;
}

/** 终端块 props（官方 TerminalBlockProps 全集） */
export interface DshTerminalBlockProps {
  /** 执行的命令 */
  readonly command: string;
  /** 工作目录（提示符标签用） */
  readonly cwd?: string;
  /** 用户主目录（cwd 等于它时折叠为 ~） */
  readonly home?: string;
  /** 命令输出（可含 ANSI 转义） */
  readonly output?: string;
  /** 结算退出码（非 0 显示状态胶囊；null 表示无退出码） */
  readonly exitCode?: number | null;
  /** 终止信号名 */
  readonly signal?: string;
  /** 命令仍在运行 */
  readonly running?: boolean;
  /** 后台任务（运行态只描述启动调用） */
  readonly background?: boolean;
  /** 折叠前最大输出行数 */
  readonly maxLines?: number;
  /** 复制控件载荷覆盖 */
  readonly copyText?: string;
  /** 是否绘制运行态点 */
  readonly runStateDot?: boolean;
  /** 布局类名 */
  readonly className?: string;
  /** 本地化文案 */
  readonly labels: DshTerminalBlockLabels;
}

/**
 * 写入系统剪贴板（本地实现，避免与 dshPrimitives 形成循环依赖）
 *
 * @param text 待写入文本
 * @returns 是否写入成功
 */
async function copyTextToClipboard(text: string): Promise<boolean> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // info 回落下方 execCommand
    }
  }
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  /** 临时文本域 */
  const el = document.createElement('textarea');
  el.value = text;
  el.setAttribute('readonly', '');
  el.style.position = 'fixed';
  el.style.left = '-9999px';
  document.body.appendChild(el);
  el.select();
  /** 复制结果 */
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(el);
  return ok;
}

/** ANSI 转义序列匹配 */
const ANSI_ESCAPE_PATTERN = new RegExp(
  `[${String.fromCharCode(27)}${String.fromCharCode(155)}][[\\]()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]`,
  'g',
);

/** 终端块外壳 */
const TermBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-2, 6px);
  background: var(--void-bg-1);
  font-family: var(--void-font-mono, monospace);
  font-size: 12px;
  color: var(--void-fg-2);
`;

/** 终端命令行 */
const TermCommandLine = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
`;

/** 终端提示符 */
const TermPrompt = styled.span`
  flex: 0 0 auto;
  color: var(--void-fg-3);
`;

/** 终端命令文本 */
const TermCommand = styled.code`
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--void-fg-1);
`;

/** 终端输出区 */
const TermOutput = styled.pre`
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--void-fg-2);
`;

/** 终端底栏（状态与复制） */
const TermFooter = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--void-fg-3);
`;

/** 终端小按钮 */
const TermLinkButton = styled.button`
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--void-fg-3);
  font-size: 11px;
  cursor: pointer;
  &:hover {
    color: var(--void-fg-1);
  }
`;

/** 终端提示符标签 */
function terminalPromptLabel(cwd: string | undefined, home: string | undefined): string {
  if (cwd === undefined || cwd === '') return '$';
  const trimmed = cwd.replace(/[/\\]+$/, '');
  if (home !== undefined && trimmed === home.replace(/[/\\]+$/, '')) return '~';
  const segment = trimmed.split(/[/\\]/).pop();
  return segment === undefined || segment === '' ? cwd : `${segment} $`;
}

/**
 * 渲染终端块（命令 / 输出 / 运行状态 / 复制 / 折叠展开）
 *
 * @param props 命令、输出、状态与文案
 * @returns 终端块元素
 */
export function DshTerminalBlock(props: DshTerminalBlockProps): ReactElement {
  const {
    command, cwd, home, output, exitCode, signal, running = false, background = false,
    maxLines = 40, copyText, runStateDot = true, className, labels,
  } = props;
  /** 输出文本 */
  const rawOutput = output ?? '';
  /** 去除 ANSI 转义后的输出行 */
  const lines = useMemo(() => {
    const plain = rawOutput.replace(ANSI_ESCAPE_PATTERN, '');
    const split = plain.split('\n');
    if (split.length > 1 && split[split.length - 1] === '') split.pop();
    return split;
  }, [rawOutput]);
  /** 是否展开全部输出 */
  const [expanded, setExpanded] = useState(false);
  /** 复制后短暂显示的已复制态 */
  const [copied, setCopied] = useState(false);
  /** 复制确认定时器 */
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => {
    if (copiedTimer.current !== undefined) clearTimeout(copiedTimer.current);
  }, []);
  /** 触发复制 */
  const onCopy = useCallback(() => {
    void copyTextToClipboard(copyText ?? rawOutput).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (copiedTimer.current !== undefined) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 1500);
    });
  }, [copyText, rawOutput]);
  /** 是否成功结算 */
  const failed = signal !== undefined || (typeof exitCode === 'number' && exitCode !== 0) || exitCode === null;
  /** 运行态 */
  const state: 'ongoing' | 'error' | 'done' = running ? 'ongoing' : failed ? 'error' : 'done';
  /** 运行态文案 */
  const stateText = state === 'ongoing' ? labels.running : state === 'error' ? labels.failed : labels.done;
  /** 状态胶囊文字（干净结算时为空） */
  const pill = background ? '' : signal !== undefined
    ? labels.signal(signal)
    : typeof exitCode === 'number' && exitCode !== 0
      ? labels.exitCode(exitCode)
      : exitCode === null ? labels.noExitCode : '';
  /** 空输出判定 */
  const empty = lines.every((line) => line.trim() === '');
  /** 是否超出高度上限 */
  const capped = !expanded && Number.isFinite(maxLines) && lines.length > maxLines;
  /** 折叠后隐藏的行数 */
  const hidden = capped ? lines.length - maxLines : 0;
  /** 当前展示的输出行 */
  const shownLines = capped ? lines.slice(0, maxLines) : lines;

  return (
    <TermBlock className={className} data-terminal-block="">
      <TermCommandLine title={command}>
        {runStateDot && <DshStateDot state={state} size={8} />}
        <TermPrompt>{terminalPromptLabel(cwd, home)}</TermPrompt>
        <TermCommand>{command}</TermCommand>
      </TermCommandLine>
      {!background && (!running || !empty) && (
        empty && !running
          ? <TermOutput>{labels.noOutput}</TermOutput>
          : <TermOutput>{shownLines.join('\n')}</TermOutput>
      )}
      <TermFooter>
        {runStateDot && <span>{stateText}</span>}
        {pill !== '' && <span>{pill}</span>}
        {capped && (
          <TermLinkButton type="button" aria-label={labels.expandAria(hidden)} onClick={() => setExpanded(true)}>
            {labels.expand(hidden)}
          </TermLinkButton>
        )}
        {expanded && Number.isFinite(maxLines) && lines.length > maxLines && (
          <TermLinkButton type="button" aria-label={labels.collapseAria} onClick={() => setExpanded(false)}>
            {labels.collapse}
          </TermLinkButton>
        )}
        <TermLinkButton type="button" onClick={onCopy}>{copied ? labels.copied : labels.copy}</TermLinkButton>
      </TermFooter>
    </TermBlock>
  );
}
