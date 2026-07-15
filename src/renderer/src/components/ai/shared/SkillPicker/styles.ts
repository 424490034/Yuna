import styled, { css } from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info Skill 选择器网格容器
export const PickerWrapper = styled.div`
  padding: 8px 0;
`;

// info Skill 卡片网格
export const CardGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
`;

// info 单个 Skill 卡片
export const SkillCardWrapper = styled.div<{ $selected: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 12px 8px;
  border-radius: 10px;
  cursor: pointer;
  transition: border-color 200ms ease, background-color 200ms ease, box-shadow 200ms ease;
  user-select: none;

  ${({ $selected }) =>
    $selected
      ? css`
          border: 1px solid var(--primary);
          background-color: var(--primary-light);
        `
      : css`
          border: 0.5px solid var(--border-color);
          background-color: var(--card);

          &:hover {
            background-color: var(--background-secondary);
            border-color: var(--text-desc);
          }
        `}
`;

// info Skill 图标
export const SkillIcon = styled.span`
  font-size: ${FontSize.XLarge};
  line-height: 1;
`;

// info Skill 名称
export const SkillName = styled.span`
  font-size: ${FontSize.Small};
  color: var(--text-primary);
  font-weight: ${FontWeight.Medium};
  text-align: center;
`;

// info Skill 描述
export const SkillDesc = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  text-align: center;
  line-height: 1.3;
`;

// info 空态
export const EmptyText = styled.div`
  text-align: center;
  padding: 16px 8px;
  font-size: ${FontSize.Small};
  color: var(--text-desc);
`;

// info 错误态
export const ErrorWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px 8px;
  font-size: ${FontSize.Small};
  color: var(--error);
`;

// info 重试按钮
export const RetryButton = styled.span`
  color: var(--primary);
  cursor: pointer;
  text-decoration: underline;

  &:hover {
    color: var(--text-primary);
  }
`;