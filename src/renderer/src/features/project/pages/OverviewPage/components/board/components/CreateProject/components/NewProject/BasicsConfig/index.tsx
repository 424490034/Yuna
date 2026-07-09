import React, { useCallback, useEffect, useMemo } from 'react';
import {
  FolderSelectInput,
  Form,
  Input,
  Select,
} from '../../../../../../../../../../../components/Form';
import { Button, Col, Row } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../../../../../../../../styles/Color';
import {
  NewProjectBasicsConfigFormName,
  NewProjectBasicsConfigFormValues,
  NewProjectFormName,
  NewProjectFormValues,
} from '../consts/form';
import {
  ProjectTypeKeys,
  ProjectTypeOptions,
} from '../../../../../../../../../../../consts/projectType/projectType';
import { WebProjectGroup } from './WebProjectGroup';
import { CustomOrderField } from './CustomOrderField';
import { ProjectFolderFormValues } from '../../ProjectFolder/consts/form';
import { Switch } from '../../../../../../../../../../../components/Form/Switch';
import { FormInstance } from 'antd/lib';

type PackageInfo = {
  scripts?: {
    [name: string]: string;
  };
  name: string;
};

type BasicsConfigProps = {
  loading: boolean;
  handleBack?: () => void;
  packageInfo?: PackageInfo;
  projectType?: ProjectTypeKeys;
  remotePullFormValues: NewProjectFormValues | ProjectFolderFormValues;
  onCreateProject: (data: NewProjectBasicsConfigFormValues) => void;
  colSpan?: number;
  labelColor?: string;
  isEdit?: boolean;
  formControl?: FormInstance;
};

export const BasicsConfig = ({
  loading,
  handleBack,
  packageInfo,
  projectType,
  remotePullFormValues,
  onCreateProject,
  colSpan = 12,
  labelColor = Color.White,
  isEdit = false,
  formControl,
}: BasicsConfigProps) => {
  const [form] = Form.useForm(formControl);

  const handleToBack = useCallback(() => {
    form.resetFields();
    handleBack?.();
  }, [form, handleBack]);

  const webPackageScripsOptions = useMemo(() => {
    if (packageInfo && packageInfo.scripts) {
      return Object.keys(packageInfo.scripts).map((item) => {
        const text = `${packageInfo.scripts?.[item]}`;

        const content = text.length >= 20 ? text.slice(0, 20) + '...' : text;

        return {
          label: `${item} | ${content}`,
          value: item,
        };
      });
    }

    return [];
  }, [packageInfo]);

  const handleInit = useCallback(() => {
    form.setFieldsValue({
      [NewProjectBasicsConfigFormName.ProjectName]: packageInfo?.name,
      [NewProjectBasicsConfigFormName.ProjectType]: projectType,
    });
  }, [form, packageInfo?.name, projectType]);

  useEffect(() => {
    if (!isEdit) {
      handleInit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packageInfo, projectType]);

  const handleReset = useCallback(() => {
    form.resetFields();
    handleInit();
  }, [form, handleInit]);

  const handleFinish = useCallback(
    (data: NewProjectBasicsConfigFormValues) => {
      onCreateProject(data);
    },
    [onCreateProject]
  );

  return (
    <Wrapper labelColor={labelColor}>
      <Form
        style={{
          padding: isEdit ? 0 : '40px',
          width: '100%',
        }}
        form={form}
        shouldShowFooter={false}
        onFinish={handleFinish}
        initialValues={{
          [NewProjectBasicsConfigFormName.ProjectPath]:
            remotePullFormValues[NewProjectFormName.LocalRemoteAddress],
        }}
      >
        <Row gutter={16}>
          <Col span={colSpan}>
            <Form.Item
              label={
                <LabelWrapper>
                  项目名称
                  <Form.Item
                    valuePropName="checked"
                    name={NewProjectBasicsConfigFormName.IsTray}
                    initialValue={false}
                    noStyle
                  >
                    <Switch
                      checkedChildren="系统托盘"
                      unCheckedChildren="系统托盘"
                      style={{
                        marginLeft: 12,
                      }}
                    />
                  </Form.Item>
                </LabelWrapper>
              }
              name={NewProjectBasicsConfigFormName.ProjectName}
              rules={[
                {
                  required: true,
                  message: '请输入项目名称',
                },
              ]}
            >
              <Input placeholder="请输入" />
            </Form.Item>
          </Col>
          <Col span={colSpan}>
            <Form.Item
              label="项目路径"
              name={NewProjectBasicsConfigFormName.ProjectPath}
              rules={[
                {
                  required: true,
                  message: '请输入项目路径',
                },
              ]}
            >
              {isEdit ? (
                <FolderSelectInput placeholder="请输入项目路径(仓库根目录)" />
              ) : (
                <Input placeholder="请输入" readOnly />
              )}
            </Form.Item>
          </Col>
          <Col span={colSpan}>
            <Form.Item
              label="自定义快捷指令"
              name={NewProjectBasicsConfigFormName.CustomOrders}
            >
              <CustomOrderField />
            </Form.Item>
          </Col>
          <Col span={colSpan}>
            <Form.Item
              label="项目类型"
              name={NewProjectBasicsConfigFormName.ProjectType}
              rules={[
                {
                  required: true,
                  message: '请选择项目类型',
                },
              ]}
            >
              <Select options={ProjectTypeOptions} placeholder="请选择" />
            </Form.Item>
          </Col>
          <WebProjectGroup
            form={form}
            packageScriptOptions={webPackageScripsOptions}
            colSpan={colSpan}
            isEdit={isEdit}
          />
        </Row>
        <Form.Item>
          <ActionWrapper>
            {handleBack && (
              <SubmitButton
                loading={loading}
                type="primary"
                onClick={handleToBack}
              >
                上一步
              </SubmitButton>
            )}

            <SubmitButton loading={loading} htmlType="submit" type="primary">
              {isEdit ? '编辑' : '创建'}项目
            </SubmitButton>
            <SubmitButton
              loading={loading}
              danger
              type="primary"
              onClick={handleReset}
            >
              重置
            </SubmitButton>
          </ActionWrapper>
        </Form.Item>
      </Form>
    </Wrapper>
  );
};

const Wrapper = styled.div<{ labelColor: string }>`
  margin-top: 24px;

  & .ant-form-item .ant-form-item-label > label {
    color: ${({ labelColor }) => (labelColor ? labelColor : Color.White)};
    &::after {
      color: ${({ labelColor }) => (labelColor ? labelColor : Color.White)};
    }
  }
`;

const ActionWrapper = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  margin-top: 16px;
`;

const SubmitButton = styled(Button)`
  min-height: 36px;
  padding: 0 34px;
  margin-right: 12px;

  background: #1677ff;
`;

const LabelWrapper = styled.div`
  display: flex;
  align-items: center;
`;
