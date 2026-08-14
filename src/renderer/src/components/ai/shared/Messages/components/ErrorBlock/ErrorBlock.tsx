// info ErrorBlock 渲染器 - 错误图标 + 分类标签 + 错误消息 + 操作按钮 + 诊断入口
import React, { useCallback, useEffect, useMemo, useState } from 'react';
// antd 按钮
import { Button } from 'antd';
// antd 图标
import {
  WifiOutlined,
  ClockCircleOutlined,
  RobotOutlined,
  StopOutlined,
  SafetyOutlined,
  PauseCircleOutlined,
  WarningOutlined,
} from '@ant-design/icons';
// 错误分类函数
import { classifyError } from './classifyError';
// 错误诊断面板
import { ErrorDiagnosisPanel } from '../ErrorDiagnosis/ErrorDiagnosisPanel';
// 类型定义
import type { ErrorBlockProps } from './ErrorBlock.types';
// 样式组件
import {
  ErrorCard,
  ErrorHeader,
  ErrorIcon,
  ErrorLabel,
  ErrorMessage,
  ErrorActions,
  ErrorDetail,
} from './ErrorBlock.styles';

/** 图标映射表 - 分类图标键 -> antd 图标组件 */
const ICON_MAP = {
  wifi: WifiOutlined,
  clock: ClockCircleOutlined,
  robot: RobotOutlined,
  stop: StopOutlined,
  safety: SafetyOutlined,
  pause: PauseCircleOutlined,
  warning: WarningOutlined,
} as const;

/** ErrorBlock 组件 - 错误卡片渲染 + 诊断入口 */
export const ErrorBlock: React.FC<ErrorBlockProps> = ({ part, onRetry }) => {
  // info 详情展开状态
  const [detailExpanded, setDetailExpanded] = useState(false);
  // info 诊断面板可见状态
  const [diagnosisVisible, setDiagnosisVisible] = useState(false);

  // info part 变化时重置展开/诊断状态（避免旧错误的状态残留到新错误）
  useEffect(() => {
    setDetailExpanded(false);
    setDiagnosisVisible(false);
  }, [part]);

  // info 获取错误分类信息
  const categoryInfo = useMemo(() => classifyError(part), [part]);

  // info 获取图标组件
  const IconComponent = useMemo(() => ICON_MAP[categoryInfo.icon], [categoryInfo.icon]);

  // info 是否显示重试按钮
  const showRetry = categoryInfo.retryable && onRetry !== undefined;

  // info 是否有详情可展开（有 code 或 statusCode）
  const hasDetail = part.data.code !== undefined || part.data.statusCode !== undefined;

  // info 切换详情展开
  const handleToggleDetail = useCallback(() => {
    setDetailExpanded((prev) => !prev);
  }, []);

  // info 重试按钮点击
  const handleRetry = useCallback(() => {
    onRetry?.();
  }, [onRetry]);

  // info 打开诊断面板
  const handleOpenDiagnosis = useCallback(() => {
    setDiagnosisVisible(true);
  }, []);

  // info 关闭诊断面板
  const handleCloseDiagnosis = useCallback(() => {
    setDiagnosisVisible(false);
  }, []);

  return (
    <>
      <ErrorCard role="alert" aria-live="polite">
        {/* 头部 - 图标 + 分类标签 */}
        <ErrorHeader>
          <ErrorIcon>
            <IconComponent />
          </ErrorIcon>
          <ErrorLabel>{categoryInfo.label}</ErrorLabel>
        </ErrorHeader>

        {/* 错误消息 */}
        <ErrorMessage>{part.data.message}</ErrorMessage>

        {/* 操作按钮 */}
        <ErrorActions>
          {showRetry && (
            <Button size="small" type="primary" onClick={handleRetry}>
              重试
            </Button>
          )}
          <Button size="small" onClick={handleOpenDiagnosis}>
            诊断
          </Button>
          {hasDetail && (
            <Button size="small" type="text" onClick={handleToggleDetail}>
              {detailExpanded ? '收起详情' : '查看详情'}
            </Button>
          )}
        </ErrorActions>

        {/* 详情展开区域 */}
        {detailExpanded && hasDetail && (
          <ErrorDetail>
            {part.data.code && `错误码: ${part.data.code}\n`}
            {part.data.statusCode && `HTTP 状态: ${part.data.statusCode}\n`}
            {`错误消息: ${part.data.message}`}
          </ErrorDetail>
        )}
      </ErrorCard>

      {/* 错误诊断面板 */}
      <ErrorDiagnosisPanel
        part={part}
        visible={diagnosisVisible}
        onClose={handleCloseDiagnosis}
        onRetry={onRetry}
      />
    </>
  );
};
