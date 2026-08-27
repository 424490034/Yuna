// info ErrorDiagnosisPanel — 错误诊断面板
// info 展示错误分类、建议解决方案、排查步骤和技术详情

import React, { useCallback, useMemo } from 'react';
import { Button } from 'antd';
import {
  WifiOutlined,
  ClockCircleOutlined,
  RobotOutlined,
  StopOutlined,
  SafetyOutlined,
  PauseCircleOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Drawer } from '../../../../../Drawer';
// info 局部主题上下文（获取主题类名，供 Drawer Portal 携带以解析 CSS 变量）
import { useAiSharedThemeContext } from '../../../../providers/AiSharedThemeProvider';
import { getErrorDiagnosis } from './diagnosisService';
import type { ErrorDiagnosisPanelProps } from './types';
import {
  PanelBody,
  ErrorSummary,
  ErrorIcon,
  ErrorInfo,
  ErrorCategoryLabel,
  ErrorMessage,
  Section,
  SectionTitle,
  SolutionList,
  SolutionItem,
  SolutionDesc,
  TroubleshootingList,
  TroubleshootingStep,
  TechDetails,
  DetailRow,
  DetailLabel,
  DetailValue,
  PanelFooter,
} from './ErrorDiagnosisPanel.styles';

// info 图标映射
const ICON_MAP = {
  wifi: WifiOutlined,
  clock: ClockCircleOutlined,
  robot: RobotOutlined,
  stop: StopOutlined,
  safety: SafetyOutlined,
  pause: PauseCircleOutlined,
  warning: WarningOutlined,
} as const;

// info 格式化时间戳
function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export const ErrorDiagnosisPanel: React.FC<ErrorDiagnosisPanelProps> = ({
  part,
  visible,
  onClose,
  onRetry,
}) => {
  // info 获取诊断结果
  const diagnosis = useMemo(() => getErrorDiagnosis(part), [part]);

  // info 主题类名（供 Drawer Portal 解析主题 CSS 变量）
  const { themeClassName } = useAiSharedThemeContext();

  // info 获取图标组件
  const IconComponent = useMemo(
    () => ICON_MAP[diagnosis.category.icon],
    [diagnosis.category.icon],
  );

  // info 重试按钮点击
  const handleRetry = useCallback(() => {
    onRetry?.();
    onClose();
  }, [onRetry, onClose]);

  // info 复制错误信息
  const handleCopy = useCallback(() => {
    const text = `错误码: ${diagnosis.code || 'N/A'}\n错误消息: ${diagnosis.message}\n时间: ${formatTime(diagnosis.timestamp)}`;
    navigator.clipboard.writeText(text).catch(() => {
      // info 静默处理复制失败
    });
  }, [diagnosis]);

  return (
    <Drawer
      title="错误诊断"
      open={visible}
      onClose={onClose}
      size="480"
      rootClassName={themeClassName}
      titleColor="var(--text-primary)"
      selectionBg="var(--primary)"
    >
      <PanelBody>
        {/* 错误摘要 */}
        <ErrorSummary>
          <ErrorIcon>
            <IconComponent />
          </ErrorIcon>
          <ErrorInfo>
            <ErrorCategoryLabel>{diagnosis.category.label}</ErrorCategoryLabel>
            <ErrorMessage>{diagnosis.message}</ErrorMessage>
          </ErrorInfo>
        </ErrorSummary>

        {/* 建议解决方案 */}
        <Section>
          <SectionTitle>建议解决方案</SectionTitle>
          <SolutionList role="list">
            {diagnosis.solutions.map((solution, idx) => (
              <SolutionItem key={`solution-${idx}-${solution.actionType}`} role="listitem">
                <SolutionDesc>{solution.description}</SolutionDesc>
                {solution.actionType === 'retry' && onRetry ? (
                  <Button size="small" type="primary" onClick={handleRetry}>
                    重试
                  </Button>
                ) : (
                  <Button size="small">
                    {solution.actionLabel}
                  </Button>
                )}
              </SolutionItem>
            ))}
          </SolutionList>
        </Section>

        {/* 排查步骤 */}
        <Section>
          <SectionTitle>排查步骤</SectionTitle>
          <TroubleshootingList>
            {diagnosis.troubleshootingSteps.map((step, idx) => (
              <TroubleshootingStep key={`step-${idx}`}>{step}</TroubleshootingStep>
            ))}
          </TroubleshootingList>
        </Section>

        {/* 技术详情 */}
        <Section>
          <SectionTitle>技术详情</SectionTitle>
          <TechDetails>
            {diagnosis.code && (
              <DetailRow>
                <DetailLabel>错误码</DetailLabel>
                <DetailValue>{diagnosis.code}</DetailValue>
              </DetailRow>
            )}
            <DetailRow>
              <DetailLabel>错误消息</DetailLabel>
              <DetailValue>{diagnosis.message}</DetailValue>
            </DetailRow>
            <DetailRow>
              <DetailLabel>发生时间</DetailLabel>
              <DetailValue>{formatTime(diagnosis.timestamp)}</DetailValue>
            </DetailRow>
          </TechDetails>
        </Section>

        {/* 底部操作区 */}
        <PanelFooter>
          {onRetry && (
            <Button type="primary" onClick={handleRetry}>
              重试
            </Button>
          )}
          <Button onClick={handleCopy}>
            复制错误信息
          </Button>
        </PanelFooter>
      </PanelBody>
    </Drawer>
  );
};