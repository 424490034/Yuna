import styled from 'styled-components';
import { Select, Space } from 'antd';
import { ThemeColor } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/** 页面容器，沿用设置页卡片宽度 */
export const Wrapper = styled(Space)`
  width: min(96%, 1000px);
  margin: 0 7px !important;
`;

/** 页面标题 */
export const Title = styled.div`
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.SemiBold};
  color: ${ThemeColor.TextPrimary};
`;

/** 页面说明 */
export const SubTitle = styled.div`
  font-size: ${FontSize.Small};
  color: ${ThemeColor.TextDesc};
  line-height: 1.5;
`;

/** 分组标题 */
export const SectionTitle = styled.div`
  margin-top: 12px;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${ThemeColor.TextPrimary};
`;

/** 设置行，复用设置页 tile 外观但去除装饰箭头 */
export const SettingRow = styled.div`
  &.tile::after {
    display: none;
  }

  .app_settings_row_content {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .app_settings_row_extra {
    display: flex;
    align-items: center;
    margin-left: auto;
    flex-shrink: 0;
  }
`;

/** 设置项下拉选择 */
export const SettingSelect = styled(Select)`
  width: 160px;
`;

/** 保存操作区 */
export const ActionBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 12px;
`;

/** 保存提示 */
export const ActionHint = styled.span`
  font-size: ${FontSize.Small};
  color: ${ThemeColor.TextDesc};
`;

/** 加载提示 */
export const LoadingHint = styled.div`
  padding: 24px 0;
  font-size: ${FontSize.Medium};
  color: ${ThemeColor.TextDesc};
`;

/** 错误提示 */
export const ErrorHint = styled.div`
  padding: 24px 0;
  font-size: ${FontSize.Medium};
  color: ${ThemeColor.Error};
`;
