import { Col, FormInstance } from 'antd';
import React from 'react';
import {
  Form,
  Select,
} from '../../../../../../../../../../../../components/Form';
import { NewProjectBasicsConfigFormName } from '../../consts/form';
import { WebProjectTypeOptions } from '../../../../../../../../../../../../consts/projectType/webProjectType';
import { ProjectTypeKeys } from '../../../../../../../../../../../../consts/projectType/projectType';

type WebProjectTypeProps = {
  form: FormInstance;
  colSpan?: number;
};

export const WebProjectType = ({ form, colSpan }: WebProjectTypeProps) => {
  const projectType = Form.useWatch(
    NewProjectBasicsConfigFormName.ProjectType,
    form
  );

  if (!projectType || projectType !== ProjectTypeKeys.Web) {
    return <></>;
  }

  return (
    <>
      <Col span={colSpan}>
        <Form.Item
          label="web项目类型"
          name={NewProjectBasicsConfigFormName.WebProjectType}
          rules={[
            {
              required: true,
              message: '请选择web项目类型',
            },
          ]}
        >
          <Select options={WebProjectTypeOptions} placeholder="web项目类型" />
        </Form.Item>
      </Col>
    </>
  );
};
