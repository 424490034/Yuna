import React from 'react';
import { Select, Typography } from 'antd';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';

const { Text } = Typography;

/** 可用语言选项 */
const LANGUAGE_OPTIONS = [
  { value: 'eng', label: 'English' },
  { value: 'chi_sim', label: '中文简体' },
  { value: 'chi_tra', label: '中文繁体' },
  { value: 'jpn', label: '日本語' },
  { value: 'kor', label: '한국어' },
  { value: 'fra', label: 'Français' },
  { value: 'deu', label: 'Deutsch' },
  { value: 'spa', label: 'Español' },
  { value: 'rus', label: 'Русский' },
  { value: 'ara', label: 'العربية' },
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
        options={LANGUAGE_OPTIONS}
        placeholder="选择识别语言"
        style={{ width: '100%' }}
      />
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
