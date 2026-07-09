import { Col, Form, FormInstance } from 'antd';
import React from 'react';
import { NewProjectBasicsConfigFormName } from '../../consts/form';
import { ProjectTypeKeys } from '../../../../../../../../../../../../consts/projectType/projectType';
import { TabOption } from '../../../../../../../../../../../../types';
import { Select } from '../../../../../../../../../../../../components/Form';

type WebInitBuildProps = {
  form: FormInstance;
  options: TabOption<string>[];
  colSpan?: number;
};

export const WebInitBuild = ({ form, options, colSpan }: WebInitBuildProps) => {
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
        label="默认打包指令"
        name={NewProjectBasicsConfigFormName.WebInitBuild}
      >
        <Select options={options} placeholder="默认打包指令" />
      </Form.Item>
    </Col>
  );
};
