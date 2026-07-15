// info 工具渲染器共享样式组件

import styled from 'styled-components';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 渲染器根容器
export const RendererContainer = styled.div`
  font-size: ${FontSize.Small};
  line-height: 1.6;
  color: ${Color.TextPrimary};
`;

// info 工具标题行
export const ToolTitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  font-weight: ${FontWeight.Medium};
`;

// info 参数表格容器
export const ParamsTable = styled.table`
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 8px;
`;

// info 参数表格行
export const ParamsRow = styled.tr`
  border-bottom: 1px solid ${Color.BorderPrimary};

  &:last-child {
    border-bottom: none;
  }
`;

// info 参数 key 列
export const ParamKey = styled.td`
  padding: 4px 8px;
  color: ${Color.Primary};
  font-weight: ${FontWeight.Medium};
  white-space: nowrap;
  width: 120px;
  vertical-align: top;
`;

// info 参数 value 列
export const ParamValue = styled.td`
  padding: 4px 8px;
  color: ${Color.TextPrimary};
  word-break: break-all;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: ${FontSize.XSmall};
`;

// info 结果区域容器
export const ResultContainer = styled.div`
  margin-top: 8px;
  padding: 8px;
  background: ${Color.BackgroundSecondary};
  border-radius: 4px;
  border: 1px solid ${Color.BorderPrimary};
`;

// info 结果预览文本
export const ResultPreview = styled.pre`
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextPrimary};
  max-height: 300px;
  overflow-y: auto;
`;

// info 错误结果文本
export const ErrorResult = styled.pre`
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: ${FontSize.XSmall};
  color: ${Color.Error};
`;

// info 文件路径行
export const FilePathRow = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 8px;
  color: ${Color.Primary};
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: ${FontSize.XSmall};
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

// info 代码块容器
export const CodeBlockContainer = styled.div`
  background: ${Color.BackgroundSecondary};
  border-radius: 4px;
  border: 1px solid ${Color.BorderPrimary};
  padding: 8px;
  overflow-x: auto;
`;

// info 搜索结果列表
export const SearchResultList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// info 搜索结果项
export const SearchResultItem = styled.div`
  padding: 8px;
  background: ${Color.BackgroundSecondary};
  border-radius: 4px;
  border: 1px solid ${Color.BorderPrimary};
`;

// info 搜索结果标题
export const SearchResultTitle = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
`;

// info 搜索结果编号
export const SearchResultNumber = styled.span`
  color: ${Color.Primary};
  font-weight: ${FontWeight.SemiBold};
  font-size: ${FontSize.XSmall};
`;

// info 搜索结果链接
export const SearchResultLink = styled.a`
  color: ${Color.Primary};
  text-decoration: none;
  font-size: ${FontSize.Small};

  &:hover {
    text-decoration: underline;
  }
`;

// info 搜索结果摘要
export const SearchResultSnippet = styled.div`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.XSmall};
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
`;

// info 展开按钮
export const ExpandButton = styled.button`
  background: transparent;
  border: none;
  color: ${Color.Primary};
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  padding: 2px 4px;
  margin-top: 4px;

  &:hover {
    text-decoration: underline;
  }
`;

// info Bash 命令预览
export const CommandPreview = styled.pre`
  margin: 0 0 8px 0;
  padding: 8px;
  background: ${Color.BackgroundSecondary};
  border-radius: 4px;
  border: 1px solid ${Color.BorderPrimary};
  white-space: pre-wrap;
  word-break: break-all;
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextPrimary};
`;

// info 状态指示器
export const StatusIndicator = styled.span<{ $isError: boolean }>`
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: ${(props) => (props.$isError ? Color.Error : Color.Success)};
  flex-shrink: 0;
`;

// info Diff 行 - 新增
export const DiffAddLine = styled.div`
  color: ${Color.Success};
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: ${FontSize.XSmall};
  white-space: pre-wrap;
  word-break: break-all;
`;

// info Diff 行 - 删除
export const DiffRemoveLine = styled.div`
  color: ${Color.Error};
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: ${FontSize.XSmall};
  white-space: pre-wrap;
  word-break: break-all;
`;

// info Diff 行 - 普通上下文行
export const DiffContextLine = styled.div`
  color: ${Color.TextPrimary};
  font-family: 'Consolas', 'Monaco', monospace;
  font-size: ${FontSize.XSmall};
  white-space: pre-wrap;
  word-break: break-all;
`;
