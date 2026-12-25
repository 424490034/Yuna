/**
 * 设置页样式：左二级小节导航 + 右大圆角分组卡。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 两栏骨架
export const SettingsGrid = styled.div`
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 210px minmax(0, 1fr);
  gap: 20px;
  padding: 14px 24px 28px;
  overflow-y: auto;
`;

// 左小节导航列
export const SubNav = styled.nav`
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-self: start;
`;

// 小节导航项
export const SubNavItem = styled.button<{ $active: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 38px;
  padding: 0 16px;
  border: 1px solid ${({ $active }) => ($active ? theme.border : 'transparent')};
  border-radius: 9999px;
  background: ${({ $active }) => ($active ? theme.panel : 'transparent')};
  color: ${({ $active }) => ($active ? theme.textPrimary : theme.textSecondary)};
  font-size: 13px;
  font-weight: ${({ $active }) => ($active ? 600 : 400)};
  cursor: pointer;
  text-align: left;

  &:hover {
    background: ${theme.overlay};
  }
`;

// 右侧卡片列
export const SettingsBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
`;

// 分组大卡
export const SettingsCard = styled.section`
  border: 1px solid ${theme.border};
  border-radius: 26px;
  background: ${theme.panel};
  padding: 22px 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

// 卡标题
export const CardTitle = styled.h2`
  margin: 0;
  font-size: 19px;
  font-weight: 700;
  color: ${theme.textPrimary};
`;

// 字段行
export const FieldRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid ${theme.borderSoft};

  &:last-child {
    border-bottom: none;
  }
`;

// 字段说明列
export const FieldText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 200px;
  flex: 1;

  strong {
    font-size: 14px;
    font-weight: 600;
    color: ${theme.textPrimary};
  }

  span {
    font-size: 12px;
    color: ${theme.textMuted};
  }
`;

// 界面语言选择控件容器
export const LanguageSelectControl = styled.div`
  width: 180px;

  .ant-select {
    width: 100%;
  }
`;
