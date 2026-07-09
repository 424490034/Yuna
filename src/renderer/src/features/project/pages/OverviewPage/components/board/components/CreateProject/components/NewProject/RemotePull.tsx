import React, { useState } from 'react';
import { Form } from '../../../../../../../../../../components/Form';
import { NewProjectFormName, NewProjectFormValues } from './consts/form';
import { ThemeInput } from '../../../../../../../../../../components/Form/Input/ThemeInput';
import { ThemeFolderInput } from '../../../../../../../../../../components/Form/FolderSelectInput/ThemeFolderInput';
import { GitResultCard } from '../GitResultCard';
import { validateOrderStatus } from '../../../../../../../../../../validators/order';
import { OrderRunStatusKeys } from '../../../../../../../../../../consts/order';
import styled from 'styled-components';
import { Button } from 'antd';
import { Color } from '../../../../../../../../../../styles/Color';

type RemotePullProps = {
  formValues?: NewProjectFormValues;
  handleRemotePullFormValues: (data: NewProjectFormValues) => void;
};

export const RemotePull = ({
  formValues,
  handleRemotePullFormValues,
}: RemotePullProps) => {
  const [pullStatus, setPullStatus] = useState<OrderRunStatusKeys>();

  return (
    <Form
      style={{
        padding: '40px',
      }}
      shouldShowFooter={false}
      onFinish={handleRemotePullFormValues}
      initialValues={formValues}
    >
      <Form.Item
        rules={[
          {
            required: true,
            message: '请输入远程仓库地址(git仓库地址)',
          },
        ]}
        name={NewProjectFormName.RemoteRepoAddress}
      >
        <ThemeInput label="远程仓库地址(git仓库地址)" />
      </Form.Item>
      <Form.Item
        rules={[
          {
            required: true,
            message: '请选择本地仓库存放地址(本地仓库地址)',
          },
        ]}
        style={{
          marginBottom: 36,
        }}
        name={NewProjectFormName.LocalRemoteAddress}
      >
        <ThemeFolderInput label="本地仓库存放地址(本地仓库地址)" />
      </Form.Item>
      <Form.Item
        rules={[
          {
            validator: (_, value: OrderRunStatusKeys) =>
              validateOrderStatus(value),
          },
        ]}
        name={NewProjectFormName.RemotePullStatus}
      >
        <GitResultCard
          onChange={(status: OrderRunStatusKeys) => setPullStatus(status)}
        />
      </Form.Item>
      <Form.Item>
        <ActionWrapper>
          <SubmitButton
            disabled={pullStatus !== OrderRunStatusKeys.Success}
            htmlType="submit"
            type="primary"
          >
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

  &.ant-btn-primary:disabled {
    background: ${Color.DisableBackground};
  }
`;
