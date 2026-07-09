import React, { useCallback, useEffect } from 'react';
import { Drawer } from '../../../../../components/Drawer';
import { Form } from '../../../../../components/Form';
import { QuickStartField } from './QuickStartField';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import {
  ProjectModel,
  QuickStart,
} from '../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { QuickAddOrderField } from './QuickAddOrderField';

export type QuickStartConfigFormValues = {
  quickStartList: QuickStart[];
};

type QuickStartConfigProps = {
  open: boolean;
  onClose: () => void;
  projectModel: ProjectModel;
  onSubmit: (formValues: QuickStartConfigFormValues) => void;
  loading: boolean;
};

export const QuickStartConfigDrawer = ({
  open,
  onClose,
  projectModel,
  onSubmit,
  loading,
}: QuickStartConfigProps) => {
  const [form] = Form.useForm();

  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        quickStartList: projectModel?.quickStartList || [],
      });
    } else {
      form.resetFields();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSubmit = useCallback(async () => {
    const formValues = await form.validateFields();

    onSubmit(formValues);
  }, [form, onSubmit]);

  return (
    <Drawer
      title="快捷启动配置"
      open={open}
      onClose={onClose}
      size={450}
      destroyOnHidden
      zIndex={open ? 1000 : undefined}
    >
      <Form
        layout="vertical"
        form={form}
        cancelProps={{
          onClick: onClose,
        }}
        submitProps={{
          loading,
          onClick: handleSubmit,
        }}
      >
        <FormItem
          labelCol={{ span: 24 }}
          tooltip="位置排列仅列表快捷栏生效"
          label={
            <LabelWrapper>
              <span>快捷启动项</span>
              <QuickAddOrderField form={form} projectModel={projectModel} />
            </LabelWrapper>
          }
          name="quickStartList"
          rules={[{ required: true, message: '请至少选择一项快捷启动项!' }]}
        >
          <QuickStartField />
        </FormItem>
      </Form>
    </Drawer>
  );
};

const LabelWrapper = styled.div`
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

const FormItem = styled(Form.Item)`
  & label {
    width: 100%;
  }

  & .btn-icon {
    cursor: pointer;
    color: ${Color.Primary};
  }
`;
