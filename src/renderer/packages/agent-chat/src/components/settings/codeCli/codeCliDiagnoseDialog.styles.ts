// info 诊断对话框样式（检查项列表与结论文案，视觉值全部取自主题令牌）
import styled from 'styled-components';
import { Space, Typography } from 'antd';

// info 检查项列表（纵向排布，撑满对话框内容宽度）
export const CheckList = styled(Space)`
  width: 100%;
`;

// info 单项检查结论文案（与标题行保持固定上间距）
export const CheckMessage = styled(Typography.Paragraph)`
  margin: 4px 0 0;
`;

// info 证据明细文案（次要色调小字，紧贴结论文案下方）
export const EvidenceText = styled(Typography.Text)`
  display: block;
  margin-top: 2px;
  font-size: 12px;
`;

// info 修复反馈区（与列表保持固定下间距）
export const FixNoticeWrap = styled.div`
  margin-bottom: 8px;
`;
