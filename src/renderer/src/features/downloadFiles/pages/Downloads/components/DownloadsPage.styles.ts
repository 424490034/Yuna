import styled from 'styled-components';
import { Alert } from '../../../components/ui/Feedback';

/** 页面根元素 */
export const PageRoot = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  gap: 10px;
`;

/** 表格容器 */
export const TableArea = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  min-height: 0;
`;

/** 状态提示条 */
export const StateBanner = styled(Alert)`
  margin-bottom: 10px;
  align-items: center;
  justify-content: space-between;
`;
