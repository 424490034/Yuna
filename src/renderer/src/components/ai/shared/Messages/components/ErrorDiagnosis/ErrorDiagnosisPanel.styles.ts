// info ErrorDiagnosisPanel 样式

import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 面板容器
export const PanelBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 20px;
  height: 100%;
`;

// info 错误摘要区域
export const ErrorSummary = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px;
  border-radius: 10px;
  border: 0.5px solid var(--border-color);
  border-left: 3px solid var(--error);
  background: var(--error-bg, rgba(239, 68, 68, 0.04));
`;

// info 错误图标
export const ErrorIcon = styled.span`
  color: var(--error);
  font-size: 24px;
  display: flex;
  align-items: center;
  flex-shrink: 0;
`;

// info 错误信息容器
export const ErrorInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
`;

// info 错误分类标签
export const ErrorCategoryLabel = styled.span`
  color: var(--error);
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.SemiBold};
`;

// info 错误消息文本
export const ErrorMessage = styled.span`
  color: var(--text-primary);
  font-size: ${FontSize.Medium};
  line-height: 1.5;
  word-break: break-word;
`;

// info 分节容器
export const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

// info 分节标题
export const SectionTitle = styled.h3`
  margin: 0;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: var(--text-primary);
`;

// info 解决方案列表
export const SolutionList = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// info 解决方案项
export const SolutionItem = styled.li`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  background: var(--background-secondary);
  border-radius: 8px;
  border: 0.5px solid var(--border-color);
`;

// info 方案描述
export const SolutionDesc = styled.span`
  font-size: ${FontSize.Small};
  color: var(--text-primary);
  line-height: 1.5;
  flex: 1;
`;

// info 排查步骤列表
export const TroubleshootingList = styled.ol`
  margin: 0;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// info 排查步骤项
export const TroubleshootingStep = styled.li`
  font-size: ${FontSize.Small};
  color: var(--text-secondary);
  line-height: 1.6;
  padding-left: 4px;
`;

// info 技术详情区域
export const TechDetails = styled.div`
  padding: 12px;
  background: var(--background-secondary);
  border-radius: 8px;
  border: 0.5px solid var(--border-color);
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

// info 技术详情行
export const DetailRow = styled.div`
  display: flex;
  gap: 8px;
  font-size: ${FontSize.XSmall};
  line-height: 1.5;
`;

// info 详情标签
export const DetailLabel = styled.span`
  color: var(--text-quaternary);
  flex-shrink: 0;
  min-width: 60px;
`;

// info 详情值
export const DetailValue = styled.span`
  color: var(--text-secondary);
  word-break: break-all;
`;

// info 操作按钮容器
export const PanelFooter = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: auto;
  padding-top: 16px;
  border-top: 0.5px solid var(--border-color);
`;