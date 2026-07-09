import { Button, ButtonProps, Form as AntdForm, FormProps } from 'antd';
import React from 'react';
import styled from 'styled-components';
import { DatePicker } from './DatePicker';
import { FormItemLabel } from './FormItemLabel';
import { Input } from './Input';
import { Options, Select } from './Select';
import { TextArea } from './TextArea';
import { FileSelectInput } from './FileSelectInput';
import { FolderSelectInput } from './FolderSelectInput';

interface StyledFormProps<T> extends FormProps<T> {
  submitProps?: ButtonProps;
  cancelProps?: ButtonProps;
  shouldShowFooter?: boolean;
}

const SubmitButton = styled(Button)`
  min-height: 36px;
  padding: 0 34px;

  background: #1677ff;
`;

const CancelButton = styled(Button)`
  margin-left: 24px;
  min-height: 36px;
  padding: 0 34px;
`;

const ActionWrapper = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  margin-top: 16px;
`;

function Form<T>({
  submitProps,
  cancelProps,
  children,
  shouldShowFooter = true,
  ...rest
}: StyledFormProps<T>) {
  return (
    <AntdForm layout="vertical" colon={false} {...rest}>
      <>
        {children}
        {shouldShowFooter && (
          <AntdForm.Item noStyle>
            <ActionWrapper>
              <SubmitButton
                htmlType="submit"
                data-testid="confirm-button"
                type="primary"
                {...submitProps}
              >
                确定
              </SubmitButton>
              <CancelButton
                htmlType="button"
                type="text"
                data-testid="cancel-button"
                {...cancelProps}
              >
                取消
              </CancelButton>
            </ActionWrapper>
          </AntdForm.Item>
        )}
      </>
    </AntdForm>
  );
}

Form.useForm = AntdForm.useForm;

Form.useFormInstance = AntdForm.useFormInstance;

Form.useWatch = AntdForm.useWatch;

Form.Item = AntdForm.Item;

Form.List = AntdForm.List;

Form.ErrorList = AntdForm.ErrorList;

Form.Provider = AntdForm.Provider;

export {
  FormItemLabel,
  Input,
  Select,
  Options,
  DatePicker,
  TextArea,
  FileSelectInput,
  FolderSelectInput,
  Form,
};
