// info 二进制工具安装/卸载失败详情对话框（完整错误输出 + 一键复制）
import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { Button, Typography } from 'antd';
import { CheckOutlined, CopyOutlined } from '@ant-design/icons';
import { FontSize } from '../../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { useI18n } from '../../../../i18n';
import { useAntdStatic } from '../useAntdStatic';
import { codeCliTheme } from '../codeCliTheme';
import { SettingsOverlayModal } from '../../SettingsOverlayShells';

// info 二进制操作错误信息
export interface BinaryOperationError {
  // info 工具名称
  name: string;
  // info 完整错误输出
  message: string;
  // info 失败的操作类型（安装/卸载）
  action: 'install' | 'remove';
}

// info 错误详情对话框接口
export interface BinaryInstallErrorDialogProps {
  // info 当前错误（null 时关闭）
  error: BinaryOperationError | null;
  // info 开关回调
  onOpenChange: (open: boolean) => void;
  // info 弹窗挂载容器（独立窗口内挂到窗口容器，未传时走 antd 默认）
  containerEl?: HTMLElement | null;
}

// info 错误提示文案
const ErrorHint = styled(Typography.Text)`
  font-size: ${FontSize.XSmall};
`;

// info 错误输出代码块
const ErrorPre = styled.pre`
  max-height: 288px;
  margin: 12px 0 0;
  padding: 12px;
  overflow: auto;
  border-radius: 8px;
  background: ${codeCliTheme.bgSurface};
  font-family: ${codeCliTheme.fontMono};
  font-size: ${FontSize.XSmall};
  line-height: 1.6;
  color: ${codeCliTheme.textSecondary};
  white-space: pre-wrap;
  word-break: break-all;
  user-select: text;
`;

// info 二进制工具安装/卸载失败详情对话框
export function BinaryInstallErrorDialog({
  error,
  onOpenChange,
  containerEl,
}: BinaryInstallErrorDialogProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 上下文化 message 句柄（复制失败提示）
  const { message } = useAntdStatic();
  // info 复制成功标记（2s 后复位）
  const [copied, setCopied] = useState(false);
  // info 复制标记复位定时器（卸载时清理，防止卸载后 setState）
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // info 保留最近一次错误，关闭动画期间对话框内容不空
  const lastErrorRef = useRef<BinaryOperationError>({ name: '', message: '', action: 'install' });
  if (error) lastErrorRef.current = error;

  // info 错误变化时复位复制标记
  useEffect(() => {
    setCopied(false);
  }, [error?.action, error?.message, error?.name]);

  // info 组件卸载时清理复制标记复位定时器
  useEffect(
    () => () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    },
    [],
  );

  // info 复制错误内容到剪贴板
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(lastErrorRef.current.message);
      setCopied(true);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      message.error(t('settings.codeCli.dialog.errorDialog.copyFailed'));
    }
  };

  // info 是否卸载失败（决定标题与提示文案）
  const isRemove = lastErrorRef.current.action === 'remove';

  return (
    <SettingsOverlayModal
      open={!!error}
      onClose={() => onOpenChange(false)}
      title={t(
        isRemove
          ? 'settings.codeCli.dialog.errorDialog.removeTitle'
          : 'settings.codeCli.dialog.errorDialog.installTitle',
        { name: lastErrorRef.current.name },
      )}
      width={640}
      getContainer={containerEl ?? undefined}
      footer={
        <div className="ref-builtin-tool-actions">
          <Button icon={copied ? <CheckOutlined /> : <CopyOutlined />} onClick={handleCopy}>
            {copied
              ? t('settings.codeCli.dialog.errorDialog.copied')
              : t('settings.codeCli.dialog.errorDialog.copy')}
          </Button>
          <Button type="primary" onClick={() => onOpenChange(false)}>
            {t('settings.codeCli.dialog.errorDialog.close')}
          </Button>
        </div>
      }
    >
      <ErrorHint type="secondary">
        {t(
          isRemove
            ? 'settings.codeCli.dialog.errorDialog.removeHint'
            : 'settings.codeCli.dialog.errorDialog.installHint',
        )}
      </ErrorHint>
      <ErrorPre>{lastErrorRef.current.message}</ErrorPre>
    </SettingsOverlayModal>
  );
}
