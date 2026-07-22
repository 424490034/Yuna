import React from 'react';
import { Select, Typography } from 'antd';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';

const { Text } = Typography;

/** 按区域分组的语言选项 */
const LANG_GROUPS = [
  {
    label: '亚洲',
    options: [
      { value: 'chi_sim', label: '简体中文' },
      { value: 'chi_tra', label: '繁体中文' },
      { value: 'jpn', label: '日语' },
      { value: 'kor', label: '韩语' },
      { value: 'tha', label: '泰语' },
      { value: 'vie', label: '越南语' },
      { value: 'hin', label: '印地语' },
      { value: 'ara', label: '阿拉伯语' },
      { value: 'heb', label: '希伯来语' },
    ],
  },
  {
    label: '欧洲',
    options: [
      { value: 'eng', label: '英语' },
      { value: 'fra', label: '法语' },
      { value: 'deu', label: '德语' },
      { value: 'spa', label: '西班牙语' },
      { value: 'por', label: '葡萄牙语' },
      { value: 'ita', label: '意大利语' },
      { value: 'rus', label: '俄语' },
      { value: 'nld', label: '荷兰语' },
      { value: 'pol', label: '波兰语' },
      { value: 'swe', label: '瑞典语' },
      { value: 'dan', label: '丹麦语' },
      { value: 'fin', label: '芬兰语' },
      { value: 'nor', label: '挪威语' },
      { value: 'ces', label: '捷克语' },
      { value: 'hun', label: '匈牙利语' },
      { value: 'ron', label: '罗马尼亚语' },
      { value: 'ell', label: '希腊语' },
      { value: 'tur', label: '土耳其语' },
    ],
  },
  {
    label: '其他',
    options: [
      { value: 'ind', label: '印度尼西亚语' },
      { value: 'msa', label: '马来语' },
      { value: 'fil', label: '菲律宾语' },
      { value: 'ukr', label: '乌克兰语' },
    ],
  },
];

interface TesseractLanguageConfigProps {
  value: string[];
  onChange: (value: string[]) => void;
}

/** Tesseract 语言包配置组件 */
export const TesseractLanguageConfig: React.FC<
  TesseractLanguageConfigProps
> = ({ value, onChange }) => {
  return (
    <Container>
      <Label>识别语言</Label>
      <Select
        mode="multiple"
        value={value}
        onChange={onChange}
        placeholder="选择识别语言（可多选）"
        showSearch
        optionFilterProp="label"
        style={{ width: '100%' }}
      >
        {LANG_GROUPS.map((group) => (
          <Select.OptGroup key={group.label} label={group.label}>
            {group.options.map((opt) => (
              <Select.Option key={opt.value} value={opt.value} label={opt.label}>
                {opt.label}
              </Select.Option>
            ))}
          </Select.OptGroup>
        ))}
      </Select>
      <Hint>选择需要识别的语言，多选将增加识别时间</Hint>
    </Container>
  );
};

const Container = styled.div`
  margin-top: 8px;
`;

const Label = styled(Text)`
  display: block;
  margin-bottom: 4px;
  font-size: ${FontSize.XSmall};
  font-weight: 500;
`;

const Hint = styled(Text)`
  display: block;
  margin-top: 4px;
  font-size: ${FontSize.Small};
  opacity: 0.6;
`;