import { Col, Form, FormInstance } from 'antd';
import React from 'react';
import { NewProjectBasicsConfigFormName } from '../../consts/form';
import { ProjectTypeKeys } from '../../../../../../../../../../../../consts/projectType/projectType';
import { Switch } from '../../../../../../../../../../../../components/Form/Switch';
import { Select } from '../../../../../../../../../../../../components/Form';
import {
  InstallNodeModulesTypeKeys,
  InstallNodeModulesTypeOptions,
} from '../../../../../../../../../../../../consts/projectType/installType';

type WebInitInstallProps = {
  form: FormInstance;
  isEdit?: boolean;
  colSpan?: number;
};

export const WebInitInstall = ({
  form,
  colSpan,
  isEdit,
}: WebInitInstallProps) => {
  const projectType = Form.useWatch(
    NewProjectBasicsConfigFormName.ProjectType,
    form
  );

  if (!projectType || projectType !== ProjectTypeKeys.Web) {
    return <></>;
  }

  return (
    <Col span={colSpan} className="flex">
      <Form.Item
        hidden={isEdit}
        label="默认构建项目"
        name={NewProjectBasicsConfigFormName.WebInitInstall}
        valuePropName="checked"
        initialValue={false}
      >
        <Switch checkedChildren="默认安装" unCheckedChildren="自行安装" />
      </Form.Item>
      <Form.Item
        label="默认包管理"
        rules={[
          {
            required: true,
            message: '请选择默认包管理',
          },
        ]}
        initialValue={InstallNodeModulesTypeKeys.Npm}
        name={NewProjectBasicsConfigFormName.WebInitInstallType}
      >
        <Select
          options={InstallNodeModulesTypeOptions}
          placeholder="依赖默认包管理"
        />
      </Form.Item>
    </Col>
  );
};
