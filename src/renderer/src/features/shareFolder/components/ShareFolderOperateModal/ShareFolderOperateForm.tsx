import React from 'react';
import { Form, Input } from '../../../../components/Form';
import {
  ShareFolderOperateFormDict,
  ShareFolderOperateFormKeys,
  ShareFolderOperateFormValues,
} from '../../consts/operateForm/operateForm';
import { Segmented } from 'antd';
import {
  OperateFolderType,
  OperateFolderTypeOptions,
} from '../../consts/operateForm/operateFolderType';
import { ShareFileSelectCustom } from './ShareFileSelectCustom';
import { useShareFolderAdd } from '../../apis/shareFolder';
import { useMessage } from '../../../../hooks/useMessage';
import { useShareFolderStoreContext } from '../../providers/useShareFolderStore';

type ShareFolderOperateFormProps = {
  onClose: () => void;
};
export const ShareFolderOperateForm = ({
  onClose,
}: ShareFolderOperateFormProps) => {
  const { onRefreshList } = useShareFolderStoreContext();
  const [{ loading }, createTaskFetch] = useShareFolderAdd();

  const { success } = useMessage();

  const [form] = Form.useForm<ShareFolderOperateFormValues>();

  const onFinish = async (values: ShareFolderOperateFormValues) => {
    await createTaskFetch({
      data: values,
    });
    success('添加成功');
    onRefreshList();
    onClose();
  };

  const handleTypeChange = () => {
    form.setFieldValue(ShareFolderOperateFormKeys.Path, undefined);
    form.setFieldValue(ShareFolderOperateFormKeys.RoutePrefix, undefined);
  };
  return (
    <Form
      layout="horizontal"
      labelCol={{ span: 6 }}
      wrapperCol={{ span: 18 }}
      style={{ width: '100%' }}
      onFinish={onFinish}
      cancelProps={{
        onClick: onClose,
        loading,
      }}
      submitProps={{
        loading,
      }}
      shouldShowFooter
      colon
      form={form}
      initialValues={{
        [ShareFolderOperateFormKeys.Type]: OperateFolderType.File,
      }}
    >
      <Form.Item
        label={ShareFolderOperateFormDict[ShareFolderOperateFormKeys.Name]}
        name={ShareFolderOperateFormKeys.Name}
        rules={[
          {
            required: true,
            message: '请输入名称',
          },
        ]}
      >
        <Input maxLength={20} />
      </Form.Item>

      <Form.Item
        label={ShareFolderOperateFormDict[ShareFolderOperateFormKeys.Type]}
        name={ShareFolderOperateFormKeys.Type}
        rules={[
          {
            required: true,
            message: '请选择共享类型',
          },
        ]}
      >
        <Segmented
          options={OperateFolderTypeOptions}
          onChange={handleTypeChange}
        />
      </Form.Item>
      <Form.Item
        label={ShareFolderOperateFormDict[ShareFolderOperateFormKeys.Path]}
        name={ShareFolderOperateFormKeys.Path}
        rules={[
          {
            required: true,
            message: '请选择共享文件',
          },
        ]}
      >
        <ShareFileSelectCustom form={form} />
      </Form.Item>

      <Form.Item
        label={
          ShareFolderOperateFormDict[ShareFolderOperateFormKeys.RoutePrefix]
        }
        name={ShareFolderOperateFormKeys.RoutePrefix}
        rules={[
          {
            pattern: /^[A-Za-z][A-Za-z0-9]*$/,
            message: '首字母必须为字母，且只能包含字母和数字',
          },
        ]}
      >
        <Input maxLength={20} />
      </Form.Item>
    </Form>
  );
};
