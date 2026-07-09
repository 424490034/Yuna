import React, { useCallback, useState } from 'react';
import {
  ProjectModel,
  QuickStart,
} from '../../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { Tooltip } from 'antd';
import { PlusCircleOutlined } from '@ant-design/icons';
import { QuickAddOrderModal } from './QuickAddOrderModal';
import { FormInstance } from 'antd/lib';
import { Form } from '../../../../../../components/Form';
import { QuickAddOrderFormKeys, QuickAddOrderFormValues } from './consts/form';
import { handleGetRowsAndCols } from '../QuickGridLayout';
import { OpenOrderCompTypeId } from '../../../../../../../../main/utils/nodeServer/types/project/initOrderList';
import { OpenOrderCompType } from '../../../../consts/openOrderType';
import { getUUid } from '../../../../../../utils/uuid';

type QuickAddOrderFieldProps = {
  projectModel: ProjectModel;
  form: FormInstance;
};

export const QuickAddOrderField = ({
  projectModel,
  form,
}: QuickAddOrderFieldProps) => {
  const [open, setOpen] = useState(false);

  const projectOrderList = Form.useWatch('quickStartList', form);

  const handleAddOrder = useCallback(
    (formValues: QuickAddOrderFormValues) => {
      const projectOrderList = form.getFieldValue(
        'quickStartList'
      ) as QuickStart[];

      const type = formValues[QuickAddOrderFormKeys.Type];

      const id =
        type === OpenOrderCompType.ProjectOrder
          ? getUUid()
          : OpenOrderCompTypeId[type as keyof typeof OpenOrderCompTypeId];

      const newList = [
        ...projectOrderList,
        {
          id,
          i: id,
          type: formValues[QuickAddOrderFormKeys.Type],
          order: formValues[QuickAddOrderFormKeys.Order],
          title: formValues[QuickAddOrderFormKeys.Title],
          svg: formValues[QuickAddOrderFormKeys.Svg],
        },
      ].map((item, index) => {
        const { rows, cols } = handleGetRowsAndCols(index);
        return {
          ...item,
          i: item.id, // 组件数组key
          y: rows,
          x: cols,
          w: 3,
          h: 1,
        };
      });

      form.setFieldValue('quickStartList', newList);

      setOpen(false);
    },
    [form]
  );

  return (
    <>
      {open && (
        <QuickAddOrderModal
          projectModel={projectModel}
          open={open}
          onClose={() => setOpen(false)}
          projectOrderList={projectOrderList}
          onAddOrder={handleAddOrder}
        />
      )}

      <Tooltip title="自定义指令添加">
        <span className="btn-icon" onClick={() => setOpen(true)}>
          <PlusCircleOutlined />
        </span>
      </Tooltip>
    </>
  );
};
