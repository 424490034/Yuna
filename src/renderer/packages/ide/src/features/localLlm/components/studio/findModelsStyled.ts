/**
 * 找模型页样式：搜索行、档位行与三列模型卡片墙（Plinth 0.1.8 找模型原型）。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 根容器
export const FindWrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 24px 28px;
`;

// 搜索行
export const SearchRow = styled.div`
  display: flex;
  gap: 10px;
  align-items: center;

  .ant-input {
    border-radius: 9999px;
    min-height: 42px;
    padding: 0 20px;
  }

  .ant-btn {
    border-radius: 9999px;
    min-height: 42px;
    padding: 0 26px;
    font-weight: 600;
  }
`;

// 硬件摘要条
export const HardwareLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 20px;
  background: ${theme.panel};
  border: 1px solid ${theme.borderSoft};
  font-size: 13px;
  color: ${theme.textSecondary};
`;

// 卡片墙：自适应三列
export const CardGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;

  @media (max-width: 1240px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 860px) {
    grid-template-columns: 1fr;
  }
`;

// 单张仓库卡
export const RepoCard = styled.article`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px 18px 16px;
  border: 1px solid ${theme.border};
  border-radius: 26px;
  background: ${theme.panel};
  transition:
    border-color 0.15s ease,
    transform 0.15s ease;

  &:hover {
    border-color: ${theme.border};
    transform: translateY(-2px);
  }
`;

// 卡片顶部 eyebrow
export const CardEyebrow = styled.div`
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: ${theme.textMuted};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// 仓库标题
export const CardTitle = styled.h3`
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.25;
  color: ${theme.textPrimary};
  word-break: break-word;
`;

// 属性键值网格（kv）
export const KvGrid = styled.dl`
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 5px 12px;
  margin: 2px 0;
  font-size: 12.5px;

  dt {
    color: ${theme.textMuted};
  }

  dd {
    margin: 0;
    text-align: right;
    color: ${theme.textSecondary};
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

// 按钮行
export const CardActions = styled.div`
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  .ant-btn {
    border-radius: 9999px;
    font-weight: 600;
  }
`;

// 文件详情展开列表
export const FileBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid ${theme.borderSoft};
`;

// 单个文件行
export const FileLine = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: ${theme.textSecondary};
`;

// 文件名（截断）
export const FileName = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--void-code-font-family);
`;

// 排序胶囊行
export const SortRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

// 空态/加载提示盒
export const HintBox = styled.div`
  padding: 40px 24px;
  text-align: center;
  color: ${theme.textMuted};
  font-size: 13px;
`;
