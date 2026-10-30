// info Markdown 渲染样式集合（与渲染逻辑分离，保持原有视觉不变）
import styled from 'styled-components';
import { FontSize } from '../../../styles/FontSize';

// info Markdown 内容容器
export const MarkdownContainer = styled.div`
  font-size: ${FontSize.Medium};
  color: var(--text-primary);
  line-height: 1.7;
  word-break: break-word;
`;

// info 段落样式
export const StyledParagraph = styled.p`
  font-size: ${FontSize.Medium};
  color: var(--text-primary);
  line-height: 1.7;
  margin: 0 0 8px 0;

  &:last-child {
    margin-bottom: 0;
  }
`;

// info 一级标题样式
export const H1 = styled.h1`
  font-size: ${FontSize.XXXLarge};
  font-weight: 700;
  color: var(--text-primary);
  margin: 16px 0 8px 0;
  line-height: 1.4;

  &:first-child {
    margin-top: 0;
  }
`;

// info 二级标题样式
export const H2 = styled.h2`
  font-size: ${FontSize.XXLarge};
  font-weight: 700;
  color: var(--text-primary);
  margin: 14px 0 6px 0;
  line-height: 1.4;
`;

// info 三级标题样式
export const H3 = styled.h3`
  font-size: ${FontSize.XLarge};
  font-weight: 600;
  color: var(--text-primary);
  margin: 12px 0 6px 0;
  line-height: 1.4;
`;

// info 内联代码样式
export const InlineCode = styled.code`
  font-family: 'Cascadia Code', 'Fira Code', 'Courier New', Courier, monospace;
  font-size: ${FontSize.Small};
  background: var(--background-secondary);
  color: var(--text-primary);
  padding: 2px 6px;
  border-radius: 6px;
  border: 0.5px solid var(--border-color);
`;

// info 无序列表样式
export const UnorderedList = styled.ul`
  margin: 4px 0 8px 0;
  padding-left: 20px;
  line-height: 1.7;
`;

// info 有序列表样式
export const OrderedList = styled.ol`
  margin: 4px 0 8px 0;
  padding-left: 20px;
  line-height: 1.7;
`;

// info 列表项样式
export const ListItem = styled.li`
  font-size: ${FontSize.Medium};
  color: var(--text-primary);
  margin-bottom: 2px;
`;

// info 引用块样式
export const Blockquote = styled.blockquote`
  margin: 8px 0;
  padding: 8px 14px;
  border-left: 3px solid var(--primary);
  background: var(--background-secondary);
  border-radius: 0 8px 8px 0;

  & p {
    margin: 0;
  }
`;

// info 表格样式
export const Table = styled.table`
  width: 100%;
  border-collapse: collapse;
  margin: 10px 0;
  font-size: ${FontSize.Small};
`;

// info 表头单元格样式
export const TableHeader = styled.th`
  border: 0.5px solid var(--border-color);
  padding: 8px 12px;
  text-align: left;
  background: var(--background-secondary);
  font-weight: 600;
  color: var(--text-primary);
`;

// info 表格数据单元格样式
export const TableCell = styled.td`
  border: 0.5px solid var(--border-color);
  padding: 8px 12px;
  text-align: left;
  color: var(--text-primary);
`;

// info 分隔线样式
export const HorizontalRule = styled.hr`
  border: none;
  border-top: 0.5px solid var(--border-color);
  margin: 12px 0;
`;
