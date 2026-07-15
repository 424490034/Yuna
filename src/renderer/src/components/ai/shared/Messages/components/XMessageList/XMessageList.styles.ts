// info XMessageList 样式定义 — 消息虚拟列表组件的 styled-components
import styled from 'styled-components';
import { Color } from '../../../../../../styles/Color';

// info 根容器 — flex 列布局
export const XMessageListRoot = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
  background: ${Color.Background};
`;

// info 多选行容器 - Checkbox + 消息内容水平排列
export const MultiSelectRow = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
`;

// info 复选框容器 — 固定宽度不收缩
export const CheckboxWrap = styled.div`
  padding-top: 4px;
  flex-shrink: 0;
`;

// info 多选内容容器 — 占满剩余宽度
export const MultiSelectContent = styled.div`
  flex: 1;
  min-width: 0;
`;

