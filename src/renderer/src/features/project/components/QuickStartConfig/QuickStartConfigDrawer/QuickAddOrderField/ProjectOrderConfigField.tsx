import { FormInstance } from 'antd';
import React, { useCallback, useMemo } from 'react';
import { Form, Input } from '../../../../../../components/Form';
import { QuickAddOrderFormKeys, QuickAddOrderFormLabels } from './consts/form';
import { OpenOrderCompType } from '../../../../consts/openOrderType';
import { Cascader } from '../../../../../../components/Form/Cascader';
import { ProjectModel } from '../../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { useGetProjectPackage } from '../../../../apis/project';
import { SvgSelect } from './SvgSelect';
import { ProjectOrderSvg } from '../../../../consts/svg';
import { BaseOptionType } from 'antd/lib/select';

type Option = {
  value: string;
  label: string;
  children?: Option[];
  disabled?: boolean;
};

type ProjectOrderConfigFieldProps = {
  form: FormInstance;
  projectModel: ProjectModel;
};

export const ProjectOrderConfigField = ({
  form,
  projectModel,
}: ProjectOrderConfigFieldProps) => {
  const formType = Form.useWatch(QuickAddOrderFormKeys.Type, form);

  const [{ data: packageData, loading }] = useGetProjectPackage(
    projectModel.id
  );

  const isRequired = useMemo(() => {
    return formType === OpenOrderCompType.ProjectOrder;
  }, [formType]);

  const cascaderOptions = useMemo((): Option[] => {
    return [
      {
        label: '自定义快捷指令',
        value: 'custom',
        disabled:
          !projectModel?.customOrders?.length ||
          projectModel?.customOrders?.length === 0,
        children:
          projectModel?.customOrders && projectModel?.customOrders?.length
            ? projectModel.customOrders.map((item) => {
                return {
                  label: item.name,
                  value: item.value,
                };
              })
            : [],
      },
      {
        label: '项目script内部指令',
        value: 'project',
        children:
          packageData && packageData?.scripts
            ? Object.keys(packageData?.scripts).map((item) => {
                return {
                  label: item,
                  value: item,
                };
              })
            : [],
      },
    ];
  }, [packageData, projectModel.customOrders]);

  const handleChange = useCallback(
    (value: (string | number | null)[], selectOptions: BaseOptionType[]) => {
      const orderType = value[0];
      const orderValue = value[value.length - 1];

      if (orderType === 'project') {
        form.setFieldsValue({
          [QuickAddOrderFormKeys.Order]: `${projectModel.installType} run ${
            value[value.length - 1]
          }`,
          [QuickAddOrderFormKeys.Svg]: ProjectOrderSvg.ProjectRun,
          [QuickAddOrderFormKeys.Title]:
            selectOptions[selectOptions.length - 1].label,
        });
      } else {
        form.setFieldsValue({
          [QuickAddOrderFormKeys.Order]: orderValue,
          [QuickAddOrderFormKeys.Svg]: ProjectOrderSvg.ProjectRun,
          [QuickAddOrderFormKeys.Title]:
            selectOptions[selectOptions.length - 1].label,
        });
      }
    },
    [form, projectModel.installType]
  );
  return (
    <Form.Item hidden={formType !== OpenOrderCompType.ProjectOrder}>
      <Form.Item
        label={QuickAddOrderFormLabels[QuickAddOrderFormKeys.OrderSelect]}
        name={QuickAddOrderFormKeys.OrderSelect}
        rules={[{ required: isRequired, message: '请至少选择一项快捷启动项!' }]}
      >
        <Cascader
          options={cascaderOptions}
          onChange={handleChange}
          loading={loading}
          placeholder="请选择快捷启动项"
        />
      </Form.Item>
      <Form.Item
        label={QuickAddOrderFormLabels[QuickAddOrderFormKeys.Order]}
        name={QuickAddOrderFormKeys.Order}
        rules={[{ required: isRequired, message: '请至少快捷启动项!' }]}
      >
        <Input readOnly placeholder="请选择项目指令" />
      </Form.Item>
      <Form.Item
        label={QuickAddOrderFormLabels[QuickAddOrderFormKeys.Title]}
        name={QuickAddOrderFormKeys.Title}
        tooltip="会在执行终端中显示该标题"
        rules={[{ required: isRequired, message: '请至少指令识别标题!' }]}
      >
        <Input placeholder="请输入指令识别标题" />
      </Form.Item>
      <Form.Item
        label={QuickAddOrderFormLabels[QuickAddOrderFormKeys.Svg]}
        name={QuickAddOrderFormKeys.Svg}
        rules={[{ required: isRequired, message: '请选择指令logo!' }]}
      >
        <SvgSelect />
      </Form.Item>
    </Form.Item>
  );
};
