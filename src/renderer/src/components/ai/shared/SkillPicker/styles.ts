import styled, { css } from 'styled-components';
import { Color } from '../../../../styles/Color';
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
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 200ms ease, background-color 200ms ease, box-shadow 200ms ease;
  user-select: none;

  ${({ $selected }) =>
    $selected
      ? css`
          border: 2px solid ${Color.Primary};
          background-color: ${Color.PrimaryLight};
          box-shadow: 0 0 0 1px ${Color.PrimaryAlpha};
        `
      : css`
          border: 1px solid ${Color.BorderColor};
          background-color: transparent;

          &:hover {
            background-color: ${Color.BackgroundSecondary};
            border-color: ${Color.TextDesc};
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
  color: ${Color.TextPrimary};
  font-weight: ${FontWeight.Medium};
  text-align: center;
`;

// info Skill 描述
export const SkillDesc = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  text-align: center;
  line-height: 1.3;
`;

// info 空态
export const EmptyText = styled.div`
  text-align: center;
  padding: 16px 8px;
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
`;

// info 错误态
export const ErrorWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px 8px;
  font-size: ${FontSize.Small};
  color: ${Color.Error};
`;

// info 重试按钮
export const RetryButton = styled.span`
  color: ${Color.Primary};
  cursor: pointer;
  text-decoration: underline;

  &:hover {
    color: ${Color.TextPrimaryIcon};
  }
`;
