import { Col, Form, FormInstance } from 'antd';
import React from 'react';
import { NewProjectBasicsConfigFormName } from '../../consts/form';
import { ProjectTypeKeys } from '../../../../../../../../../../../../consts/projectType/projectType';
import { TabOption } from '../../../../../../../../../../../../types';
import { Select } from '../../../../../../../../../../../../components/Form';

type WebInitStartProps = {
  form: FormInstance;
  options: TabOption<string>[];
  colSpan?: number;
};

export const WebInitStart = ({ form, options, colSpan }: WebInitStartProps) => {
  const projectType = Form.useWatch(
    NewProjectBasicsConfigFormName.ProjectType,
    form
  );

  if (!projectType || projectType !== ProjectTypeKeys.Web) {
    return <></>;
  }

  return (
    <Col span={colSpan}>
      <Form.Item
        label="web默认启动指令"
        name={NewProjectBasicsConfigFormName.WebInitStart}
      >
        <Select options={options} placeholder="web默认启动指令" />
      </Form.Item>
    </Col>
  );
};
