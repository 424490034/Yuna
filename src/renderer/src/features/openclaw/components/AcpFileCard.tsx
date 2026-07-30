/**
 * AcpFileCard 组件
 * 文件卡片容器，支持主操作按钮、"打开方式"下拉菜单和尾部插槽
 * 从 ClawX 移植，适配 yuan-platform 的 styled-components + antd 技术栈
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, AppWindow, FolderOpen, Globe } from 'lucide-react';
import { Dropdown, message } from 'antd';
import type { MenuProps } from 'antd';
import styled from 'styled-components';
import { hostApi, type AttachmentFileRef } from '../lib/host-api';
import { extnameOf, isHtmlPreviewExt } from '../lib/generated-files';
import { useArtifactPanelStore } from '../stores/artifact-panel';

/* ============ 类型定义 ============ */

/** 文件目标：附件或工作区文件 */
export type AcpFileTarget =
  | { kind: 'attachment'; ref: AttachmentFileRef }
  | { kind: 'workspace'; ref: { workspaceRoot: string; relativePath: string } };

/** 打开方式处理器信息 */
interface OpenHandlerInfo {
  handlerId: string;
  name: string;
  iconDataUrl?: string;
  isDefault: boolean;
}

/* ============ 常量 ============ */

/** 图标 data URL 最大长度限制 */
const MAX_ICON_DATA_URL_LENGTH = 65_536;

/* ============ 工具函数 ============ */

/** 验证图标 data URL 格式是否合法 */
function validIconDataUrl(value: string | undefined): value is string {
  return Boolean(
    value &&
    value.length <= MAX_ICON_DATA_URL_LENGTH &&
    /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value),
  );
}

/** 生成文件目标的唯一键 */
function fileTargetKey(target: AcpFileTarget): string {
  if (target.kind === 'workspace') {
    return JSON.stringify([target.kind, target.ref.workspaceRoot, target.ref.relativePath]);
  }
  return JSON.stringify([
    target.kind,
    target.ref.sessionKey,
    target.ref.generation,
    target.ref.uri,
    target.ref.stagingId,
    target.ref.transcriptMessageId,
  ]);
}

/** 从 file:// URI 中提取文件系统路径 */
function filePathFromUri(uri: string): string {
  if (/^file:\/\/\//i.test(uri)) {
    try {
      return decodeURIComponent(uri.slice(7));
    } catch {
      return uri.slice(7);
    }
  }
  if (/^file:\/\/localhost\//i.test(uri)) {
    try {
      return decodeURIComponent(uri.slice(16));
    } catch {
      return uri.slice(16);
    }
  }
  return uri;
}

/** 将绝对路径转换为 file:// URL */
function absolutePathToFileUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const absolutePath = normalized.startsWith('/') ? normalized : `/${normalized}`;
  const encodedPath = absolutePath
    .split('/')
    .map((segment, index) => {
      if (index === 0) return '';
      if (index === 1 && /^[A-Za-z]:$/.test(segment)) return segment;
      return encodeURIComponent(segment);
    })
    .join('/');
  return `file://${encodedPath}`;
}

/** 获取内置浏览器中打开 HTML 文件的 URL */
function builtInBrowserUrl(target: AcpFileTarget, name: string): string | null {
  if (!isHtmlPreviewExt(extnameOf(name))) return null;
  if (target.kind === 'workspace') {
    const root = target.ref.workspaceRoot.replace(/[\\/]+$/, '');
    const relativePath = target.ref.relativePath.replace(/^[\\/]+/, '');
    return absolutePathToFileUrl(`${root}/${relativePath}`);
  }
  try {
    const url = new URL(target.ref.uri);
    if (url.protocol !== 'file:') return null;
    if (!url.hostname) return url.href;
    if (url.hostname.toLowerCase() !== 'localhost') return null;
    return absolutePathToFileUrl(decodeURIComponent(url.pathname));
  } catch {
    return /^(?:[\\/]|[A-Za-z]:[\\/])/.test(target.ref.uri)
      ? absolutePathToFileUrl(target.ref.uri)
      : null;
  }
}

/** 从 AcpFileTarget 中提取文件系统路径 */
function getFilePathFromTarget(target: AcpFileTarget): string {
  if (target.kind === 'workspace') {
    const root = target.ref.workspaceRoot.replace(/[\\/]+$/, '');
    const relPath = target.ref.relativePath.replace(/^[\\/]+/, '');
    return `${root}/${relPath}`;
  }
  return filePathFromUri(target.ref.uri);
}

/* ============ 样式组件 ============ */

/** 卡片容器（独立模式 + 存在 openWith/trailing） */
const CardContainer = styled.div`
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.25rem;
  width: 100%;
  max-width: 100%;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--card));
  padding: 0.25rem;
  padding-right: 0.5rem;
  font-size: 0.875rem;
`;

/** 卡片容器（分组模式） */
const CardContainerGrouped = styled.div`
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.25rem;
  width: 100%;
`;

/** 主操作按钮（独立模式，内嵌在 CardContainer 中） */
const PrimaryButtonCard = styled.button<{ $disabled: boolean }>`
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 3px;
  border-radius: 0.5rem;
  padding: 0.25rem 0.5rem;
  border: none;
  background: transparent;
  text-align: left;
  cursor: ${({ $disabled }) => ($disabled ? 'not-allowed' : 'pointer')};
  opacity: ${({ $disabled }) => ($disabled ? 0.7 : 1)};
  color: ${({ $disabled }) => ($disabled ? 'hsl(var(--muted-foreground))' : 'inherit')};
  transition: background-color 0.15s ease;

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover:not(:disabled) {
    background: hsl(var(--muted) / 0.3);
  }
`;

/** 主操作按钮（独立模式，单独使用） */
const StandaloneButton = styled.button<{ $disabled: boolean }>`
  display: flex;
  width: 100%;
  max-width: 100%;
  align-items: center;
  gap: 0.75rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: hsl(var(--card));
  padding: 0.5rem 0.75rem;
  text-align: left;
  font-size: 0.875rem;
  cursor: ${({ $disabled }) => ($disabled ? 'not-allowed' : 'pointer')};
  opacity: ${({ $disabled }) => ($disabled ? 0.7 : 1)};
  color: ${({ $disabled }) => ($disabled ? 'hsl(var(--muted-foreground))' : 'inherit')};
  transition: background-color 0.15s ease;

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover:not(:disabled) {
    background: hsl(var(--muted) / 0.3);
  }
`;

/** "打开方式"触发器按钮 */
const OpenWithTrigger = styled.button`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.25rem;
  border-radius: 0.375rem;
  border: none;
  background: hsl(var(--muted) / 0.5);
  padding: 0.375rem 0.5rem;
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover {
    background: hsl(var(--muted) / 0.8);
    color: hsl(var(--foreground));
  }
`;

/** 应用图标容器 */
const IconWrapper = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.25rem;
  height: 1.25rem;
  flex-shrink: 0;
`;

const AppIconImg = styled.img`
  width: 1.25rem;
  height: 1.25rem;
  object-fit: contain;
  flex-shrink: 0;
`;

/* ============ 子组件 ============ */

/** 应用图标：显示原生图标或回退图标 */
function ApplicationIcon({ iconDataUrl }: { iconDataUrl?: string }) {
  const [failedIcon, setFailedIcon] = useState<string | null>(null);

  if (!validIconDataUrl(iconDataUrl) || failedIcon === iconDataUrl) {
    return (
      <IconWrapper>
        <AppWindow
          data-testid="acp-attachment-open-with-generic-icon"
          size={20}
          style={{ color: 'hsl(var(--muted-foreground))' }}
          aria-hidden="true"
        />
      </IconWrapper>
    );
  }

  return (
    <AppIconImg
      data-testid="acp-attachment-open-with-native-icon"
      src={iconDataUrl}
      alt=""
      onError={() => setFailedIcon(iconDataUrl)}
    />
  );
}

/* ============ AcpFileOpenWith 组件 ============ */

/** "打开方式"下拉菜单组件 */
export function AcpFileOpenWith({ target, name }: { target: AcpFileTarget; name: string }) {
  const [open, setOpen] = useState(false);
  const targetKey = fileTargetKey(target);
  const [discovery, setDiscovery] = useState<{
    targetKey: string;
    loading: boolean;
    handlers: OpenHandlerInfo[];
  }>(() => ({ targetKey, loading: false, handlers: [] }));
  const requestToken = useRef(0);
  const currentTargetKey = useRef(targetKey);
  const browserUrl = builtInBrowserUrl(target, name);
  const targetKind = target.kind;
  const attachmentSessionKey = target.kind === 'attachment' ? target.ref.sessionKey : undefined;
  const attachmentGeneration = target.kind === 'attachment' ? target.ref.generation : undefined;
  const attachmentUri = target.kind === 'attachment' ? target.ref.uri : undefined;
  const attachmentStagingId = target.kind === 'attachment' ? target.ref.stagingId : undefined;
  const attachmentTranscriptMessageId = target.kind === 'attachment' ? target.ref.transcriptMessageId : undefined;
  const workspaceRoot = target.kind === 'workspace' ? target.ref.workspaceRoot : undefined;
  const relativePath = target.kind === 'workspace' ? target.ref.relativePath : undefined;
  const activeDiscovery = discovery.targetKey === targetKey
    ? discovery
    : { targetKey, loading: true, handlers: [] };
  const { handlers, loading } = activeDiscovery;

  useLayoutEffect(() => {
    currentTargetKey.current = targetKey;
  }, [targetKey]);

  useEffect(() => {
    if (!open) return;

    const token = ++requestToken.current;
    void Promise.resolve().then(async () => {
      if (requestToken.current !== token) return;
      setDiscovery({ targetKey, loading: true, handlers: [] });

      const requestTarget: AcpFileTarget = targetKind === 'attachment'
        ? {
            kind: 'attachment',
            ref: {
              sessionKey: attachmentSessionKey!,
              generation: attachmentGeneration!,
              uri: attachmentUri!,
              ...(attachmentStagingId === undefined ? {} : { stagingId: attachmentStagingId }),
              ...(attachmentTranscriptMessageId === undefined
                ? {}
                : { transcriptMessageId: attachmentTranscriptMessageId }),
            },
          }
        : {
            kind: 'workspace',
            ref: { workspaceRoot: workspaceRoot!, relativePath: relativePath! },
          };
      try {
        const filePath = getFilePathFromTarget(requestTarget);
        const result = await hostApi.files.listOpenHandlers(filePath);
        if (requestToken.current !== token) return;
        // 将通用 handler 格式转为 OpenHandlerInfo 格式
        const nextHandlers: OpenHandlerInfo[] = (result.ok ? (result.handlers ?? []) : []).map((h) => ({
          handlerId: h.id,
          name: h.name,
          isDefault: false,
        }));
        setDiscovery({
          targetKey,
          loading: false,
          handlers: nextHandlers.sort((left, right) => {
            if (left.isDefault !== right.isDefault) return left.isDefault ? -1 : 1;
            return left.name.localeCompare(right.name);
          }),
        });
      } catch {
        if (requestToken.current === token) setDiscovery({ targetKey, loading: false, handlers: [] });
      }
    });

    return () => {
      if (requestToken.current === token) requestToken.current += 1;
    };
  }, [
    attachmentGeneration,
    attachmentSessionKey,
    attachmentStagingId,
    attachmentTranscriptMessageId,
    attachmentUri,
    open,
    relativePath,
    targetKey,
    targetKind,
    workspaceRoot,
  ]);

  useEffect(() => () => {
    requestToken.current += 1;
  }, []);

  /** 使用指定应用打开文件 */
  const openWith = async (handlerId: string) => {
    try {
      const filePath = getFilePathFromTarget(target);
      const result = await hostApi.files.openWith(filePath, handlerId);
      if (!result.ok) {
        message.error('打开文件失败');
      }
    } catch {
      message.error('打开文件失败');
    }
  };

  /** 在文件管理器中显示文件 */
  const reveal = async () => {
    try {
      const filePath = getFilePathFromTarget(target);
      const result = await hostApi.files.revealInFolder(filePath);
      if (!result.ok) {
        message.error('在文件管理器中显示失败');
      }
    } catch {
      message.error('在文件管理器中显示失败');
    }
  };

  /** 打开内置浏览器预览 HTML 文件 */
  const openInBuiltInBrowser = () => {
    if (!browserUrl) return;
    useArtifactPanelStore.getState().openWebBrowser(browserUrl);
  };

  /* 构建菜单项 */
  const menuItems: MenuProps['items'] = [];

  if (browserUrl) {
    menuItems.push({
      key: 'built-in-browser',
      icon: <Globe size={16} style={{ color: 'hsl(var(--muted-foreground))' }} aria-hidden="true" />,
      label: '在浏览器中打开',
      onClick: () => void openInBuiltInBrowser(),
    });
    menuItems.push({ type: 'divider' });
  }

  if (loading) {
    menuItems.push({
      key: 'loading',
      disabled: true,
      icon: <AppWindow size={16} aria-hidden="true" />,
      label: <span style={{ color: 'hsl(var(--muted-foreground))' }}>正在搜索应用...</span>,
    });
  }

  if (!loading) {
    handlers.forEach((handler) => {
      menuItems.push({
        key: handler.handlerId,
        icon: <ApplicationIcon iconDataUrl={handler.iconDataUrl} />,
        label: <span className="truncate">{handler.name}</span>,
        onClick: () => void openWith(handler.handlerId),
      });
    });
  }

  if (handlers.length > 0 || loading) {
    menuItems.push({ type: 'divider' });
  }

  menuItems.push({
    key: 'reveal',
    icon: <FolderOpen size={16} style={{ color: 'hsl(var(--muted-foreground))' }} aria-hidden="true" />,
    label: '在文件管理器中显示',
    onClick: () => void reveal(),
  });

  return (
    <Dropdown
      menu={{ items: menuItems }}
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          setDiscovery({ targetKey, loading: true, handlers: [] });
        } else {
          requestToken.current += 1;
          setDiscovery((current) => (
            current.targetKey === targetKey ? { ...current, loading: false } : current
          ));
        }
        setOpen(nextOpen);
      }}
      trigger={['click']}
    >
      <OpenWithTrigger
        type="button"
        data-testid="acp-attachment-open-with-trigger"
        aria-label={`打开方式: ${name}`}
      >
        <span>打开方式</span>
        <ChevronDown size={14} aria-hidden="true" />
      </OpenWithTrigger>
    </Dropdown>
  );
}

/* ============ AcpFileCard 组件 ============ */

/** 文件卡片组件 */
export function AcpFileCard({
  variant,
  children,
  primaryAriaLabel,
  primaryTestId,
  primaryDisabled = false,
  onPrimary,
  openWith,
  trailing,
}: {
  variant: 'standalone' | 'grouped';
  children: ReactNode;
  primaryAriaLabel: string;
  primaryTestId?: string;
  primaryDisabled?: boolean;
  onPrimary: () => void;
  openWith?: { target: AcpFileTarget; name: string };
  trailing?: ReactNode;
}) {
  /* 主操作按钮 */
  const primary = (
    <PrimaryButtonCard
      type="button"
      disabled={primaryDisabled}
      data-testid={primaryTestId}
      aria-label={primaryAriaLabel}
      $disabled={primaryDisabled}
      onClick={onPrimary}
    >
      {children}
    </PrimaryButtonCard>
  );

  /* 独立模式且没有 openWith/trailing：直接渲染完整按钮 */
  if (variant === 'standalone' && !openWith && !trailing) {
    return (
      <StandaloneButton
        type="button"
        disabled={primaryDisabled}
        data-testid={primaryTestId}
        aria-label={primaryAriaLabel}
        $disabled={primaryDisabled}
        onClick={onPrimary}
      >
        {children}
      </StandaloneButton>
    );
  }

  /* 带 openWith/trailing 的布局 */
  const Container = variant === 'standalone' ? CardContainer : CardContainerGrouped;

  return (
    <Container>
      {primary}
      {trailing}
      {openWith && <AcpFileOpenWith target={openWith.target} name={openWith.name} />}
    </Container>
  );
}