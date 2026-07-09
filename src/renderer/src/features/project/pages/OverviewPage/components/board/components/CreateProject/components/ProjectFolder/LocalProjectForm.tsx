import React from 'react';
import { ProjectFolderFormName, ProjectFolderFormValues } from './consts/form';
import { Form } from '../../../../../../../../../../components/Form';
import { ThemeFolderInput } from '../../../../../../../../../../components/Form/FolderSelectInput/ThemeFolderInput';
import styled from 'styled-components';
import { Button } from 'antd';

type LocalProjectFormProps = {
  loading: boolean;
  initialValues?: ProjectFolderFormValues;
  onLocalProjectFormValues: (data: ProjectFolderFormValues) => void;
};

export const LocalProjectForm = ({
  initialValues,
  onLocalProjectFormValues,
  loading,
}: LocalProjectFormProps) => {
  return (
    <Form
      style={{
        padding: '40px',
        marginTop: 100,
      }}
      shouldShowFooter={false}
      onFinish={onLocalProjectFormValues}
      initialValues={initialValues}
    >
      <Form.Item
        rules={[
          {
            required: true,
            message: '请选择本地仓库存放地址(本地仓库根目录)',
          },
        ]}
        style={{
          marginBottom: 36,
        }}
        name={ProjectFolderFormName.LocalRemoteAddress}
      >
        <ThemeFolderInput label="本地仓库存放地址(本地仓库根目录)" />
      </Form.Item>
      <Form.Item>
        <ActionWrapper>
          <SubmitButton loading={loading} htmlType="submit" type="primary">
            下一步
          </SubmitButton>
        </ActionWrapper>
      </Form.Item>
    </Form>
  );
};

const ActionWrapper = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  margin-top: 16px;
`;

const SubmitButton = styled(Button)`
  min-height: 36px;
  padding: 0 34px;

  background: #1677ff;
`;
