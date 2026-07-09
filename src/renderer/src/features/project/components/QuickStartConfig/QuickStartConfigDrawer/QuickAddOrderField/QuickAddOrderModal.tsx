import React, { useCallback, useEffect, useMemo } from 'react';
import { Modal } from '../../../../../../components/Modal';
import {
  ProjectModel,
  QuickStart,
} from '../../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { Form, Select } from '../../../../../../components/Form';
import {
  QuickAddOrderFormKeys,
  QuickAddOrderFormLabels,
  QuickAddOrderFormValues,
} from './consts/form';
import { useGetProjectOrderOptions } from '../../../../apis/project';
import { ProjectOrderConfigField } from './ProjectOrderConfigField';
import { OpenOrderCompType } from '../../../../consts/openOrderType';

type QuickAddOrderModalProps = {
  open: boolean;
  onClose: () => void;
  projectModel: ProjectModel;
  projectOrderList: QuickStart[];
  onAddOrder: (formValues: QuickAddOrderFormValues) => void;
};

export const QuickAddOrderModal = ({
  open,
  onClose,
  onAddOrder,
  projectModel,
  projectOrderList = [],
}: QuickAddOrderModalProps) => {
  const [form] = Form.useForm();

  const [{ data: options = [], loading }] = useGetProjectOrderOptions(
    projectModel.id
  );

  const filterOptions = useMemo(() => {
    if (options && options?.length) {
      return options?.map((item) => {
        if (item.value === OpenOrderCompType.ProjectOrder) {
          return item;
        }
        return {
          ...item,
          disabled:
            projectOrderList.findIndex((res) => res.type === item.value) !== -1,
        };
      });
    }
    return [];
  }, [options, projectOrderList]);

  useEffect(() => {
    if (!open) {
      form.resetFields();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleAddOrder = useCallback(async () => {
    const formValues = await form.validateFields();
    onAddOrder(formValues);
  }, [form, onAddOrder]);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      zIndex={open ? 1005 : undefined}
      footer={false}
    >
      <Form
        cancelProps={{
          onClick: onClose,
        }}
        submitProps={{
          onClick: handleAddOrder,
        }}
        layout="horizontal"
        style={{
          width: '100%',
        }}
        form={form}
      >
        <Form.Item
          label={QuickAddOrderFormLabels[QuickAddOrderFormKeys.Type]}
          name={QuickAddOrderFormKeys.Type}
          rules={[{ required: true, message: '请至少选择一项快捷启动项!' }]}
        >
          <Select options={filterOptions} loading={loading} />
        </Form.Item>
        <ProjectOrderConfigField projectModel={projectModel} form={form} />
      </Form>
    </Modal>
  );
};
