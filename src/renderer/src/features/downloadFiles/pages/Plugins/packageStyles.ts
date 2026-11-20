import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 诊断信息网格 */
export const DiagnosticGrid = styled.div`
  display: grid;
  grid-template-columns: 128px minmax(0, 1fr);
  gap: 8px 14px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;

  @media (max-width: 720px) {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }
`;

/** 诊断字段标签 */
export const DiagnosticLabel = styled.span`
  color: var(--dl-muted-foreground);
`;

/** 诊断字段值 */
export const DiagnosticValue = styled.span`
  min-width: 0;
  color: var(--dl-foreground);
  overflow-wrap: anywhere;
`;

/** 等宽文本 */
export const Mono = styled.code`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-foreground);
  overflow-wrap: anywhere;
`;

/** 贡献规则列表 */
export const ContributionList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

/** 贡献规则分组 */
export const ContributionGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/** 规则行 */
export const RuleRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 调用关系行 */
export const GraphRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 弹窗内容区 */
export const ModalBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

/** 路径输入行 */
export const PathRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;

  & > input {
    flex: 1;
    min-width: 0;
  }
`;
