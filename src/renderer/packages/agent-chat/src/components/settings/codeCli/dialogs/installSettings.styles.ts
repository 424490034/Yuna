// info 下载源设置弹窗样式（字段说明 / URL 行 / 预设下拉 / 开关行；主题令牌透传）
import styled from 'styled-components';
import { Input, Select } from 'antd';
import { FontSize } from '../../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { codeCliTheme } from '../codeCliTheme';

// info 字段说明
export const FieldHint = styled.div`
  margin-top: 6px;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
  line-height: 1.6;
`;

// info URL 输入 + 预设下拉行
export const UrlRow = styled.div`
  display: flex;
  gap: 8px;
`;

// info 预设下拉（固定宽度，仅用于填入预设值；显式 string 泛型保持 onChange 推断）
export const PresetSelect = styled(Select<string>)`
  width: 140px;
  flex-shrink: 0;
`;

// info URL 输入框（占满剩余宽度）
export const UrlInput = styled(Input)`
  flex: 1;
`;

// info 开关行（标签区 + 开关两端分布）
export const SwitchRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

// info 开关标签区（标题 + 说明）
export const SwitchLabel = styled.div`
  flex: 1;
`;
