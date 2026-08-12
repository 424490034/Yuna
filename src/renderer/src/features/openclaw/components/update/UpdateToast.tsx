/**
 * 更新提示卡片
 * 用于「发现新版本 / 下载完成」的全局提示，遵循 antd 主题
 */
import { DownloadOutlined, RocketOutlined, CloseOutlined } from '@ant-design/icons';
import { Button } from '../ui/button';
import type { CSSProperties } from 'react';

/** 更新提示类型 */
export type UpdateToastVariant = 'available' | 'downloaded';

/** 更新提示属性 */
export interface UpdateToastProps {
  /** 提示类型：available=发现新版本，downloaded=下载完成 */
  variant: UpdateToastVariant;
  /** 标题 */
  title: string;
  /** 描述 */
  description: string;
  /** 主操作按钮文案 */
  primaryActionLabel: string;
  /** 关闭按钮文案 */
  dismissLabel: string;
  /** 主操作回调 */
  onPrimaryAction: () => void;
  /** 关闭回调 */
  onDismiss: () => void;
}

/* 卡片容器样式 */
const cardStyle: CSSProperties = {
  pointerEvents: 'auto',
  width: 260,
  maxWidth: 'calc(100vw - 2rem)',
  borderRadius: 8,
  border: '1px solid var(--border, #e5e7eb)',
  background: 'var(--popover, var(--card, #ffffff))',
  color: 'var(--popover-foreground, var(--foreground, #111827))',
  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
  padding: 14,
};

/**
 * 更新提示卡片组件
 * 由 UpdateNotifier 在全局挂载，展示更新操作入口
 */
export function UpdateToast({
  variant,
  title,
  description,
  primaryActionLabel,
  dismissLabel,
  onPrimaryAction,
  onDismiss,
}: UpdateToastProps) {
  const Icon = variant === 'downloaded' ? RocketOutlined : DownloadOutlined;

  return (
    <div role="status" aria-live="polite" style={cardStyle}>
      <div style={{ position: 'relative' }}>
        <p
          style={{
            padding: '0 28px',
            textAlign: 'center',
            fontSize: 14,
            fontWeight: 600,
            lineHeight: '20px',
            margin: 0,
          }}
        >
          {title}
        </p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={dismissLabel}
          style={{
            position: 'absolute',
            right: 4,
            top: 0,
            display: 'inline-flex',
            height: 24,
            width: 24,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 6,
            border: 'none',
            background: 'transparent',
            color: 'var(--muted-foreground, #6b7280)',
            cursor: 'pointer',
          }}
        >
          <CloseOutlined style={{ fontSize: 12 }} aria-hidden />
        </button>

        <p
          style={{
            marginTop: 6,
            fontSize: 12,
            lineHeight: '20px',
            color: 'var(--muted-foreground, #6b7280)',
            marginBottom: 0,
          }}
        >
          {description}
        </p>

        <div
          style={{
            marginTop: 12,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 8,
          }}
        >
          <Button size="sm" variant="ghost" onClick={onDismiss} style={{ height: 32, padding: '0 12px', fontSize: 12 }}>
            {dismissLabel}
          </Button>
          <Button size="sm" onClick={onPrimaryAction} style={{ height: 32, padding: '0 12px', fontSize: 12 }}>
            <Icon style={{ marginRight: 6, fontSize: 12 }} aria-hidden />
            {primaryActionLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default UpdateToast;
