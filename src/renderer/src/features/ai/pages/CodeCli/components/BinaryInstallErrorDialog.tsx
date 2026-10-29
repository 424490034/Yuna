// info 二进制工具安装/卸载失败详情对话框（完整错误输出 + 一键复制）
import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { Button, Typography, message } from 'antd';
import { CheckOutlined, CopyOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';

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
  background: ${Color.Background};
  font-family: monospace;
  font-size: ${FontSize.XSmall};
  line-height: 1.6;
  color: ${Color.TextSecondary};
  white-space: pre-wrap;
  word-break: break-all;
  user-select: text;
`;

/** 二进制工具安装/卸载失败详情对话框 */
export function BinaryInstallErrorDialog({ error, onOpenChange }: BinaryInstallErrorDialogProps) {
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
      message.error('复制失败');
    }
  };

  const isRemove = lastErrorRef.current.action === 'remove';

  return (
    <Modal
      open={!!error}
      onCancel={() => onOpenChange(false)}
      title={`${isRemove ? '卸载' : '安装'}失败：${lastErrorRef.current.name}`}
      getContainer={() => getAiWindowContainer()}
      footer={
        <>
          <Button icon={copied ? <CheckOutlined /> : <CopyOutlined />} onClick={handleCopy}>
            {copied ? '已复制' : '复制'}
          </Button>
          <Button type="primary" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
        </>
      }
    >
      <ErrorHint type="secondary">
        {isRemove ? '工具卸载失败，请检查错误输出后重试。' : '工具安装失败，请检查错误输出后重试。'}
      </ErrorHint>
      <ErrorPre>{lastErrorRef.current.message}</ErrorPre>
    </Modal>
  );
}
