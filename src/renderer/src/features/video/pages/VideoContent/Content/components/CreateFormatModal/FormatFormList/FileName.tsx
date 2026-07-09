import React from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { Form } from '../../../../../../../../components/Form';
import { CreateFormatFormName } from '../consts/form';
import { Tooltip } from 'antd';

const Text = ({ value, initText }: { value?: string; initText?: string }) => {
  return value ? (
    <Tooltip title={value}>
      <TextSpan>{value && value}</TextSpan>
    </Tooltip>
  ) : (
    <TextSpan>{initText}</TextSpan>
  );
};

type FileNameProps = {
  listName: number;
  restField: { fieldKey?: number };
};

export const FileName = ({ listName, restField }: FileNameProps) => {
  return (
    <>
      <Form.Item
        noStyle
        {...restField}
        name={[listName, CreateFormatFormName.Name]}
      >
        <Text initText="拖动视频文件即可生成数据" />
      </Form.Item>
      <Form.Item
        noStyle
        {...restField}
        name={[listName, CreateFormatFormName.FilePath]}
      >
        <Text />
      </Form.Item>
    </>
  );
};

const TextSpan = styled.div`
  font-size: ${FontSize.Small};
  margin-bottom: 4px;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  width: 100%;
`;
