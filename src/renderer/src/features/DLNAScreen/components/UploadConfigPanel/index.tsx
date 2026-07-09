import React, { useCallback, useEffect } from 'react';
import { Button, InputNumber, message } from 'antd';
import styled from 'styled-components';
import { FolderSelectInput, Form } from '../../../../components/Form';
import {
  useDLNAUploadConfigEdit,
  useDLNAUploadConfigQuery,
} from '../../../../apis/dlna';
import type { DLNAUploadConfigEditRequest } from '../../../../apis/dlna';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

export const UploadConfigPanel: React.FC = () => {
  // 上传配置表单实例
  const [form] = Form.useForm<DLNAUploadConfigEditRequest>();

  // 上传配置查询接口
  const [{ data: uploadConfig, loading: queryLoading }, queryUploadConfig] = useDLNAUploadConfigQuery();

  // 上传配置编辑接口
  const [{ loading: editLoading }, editUploadConfig] = useDLNAUploadConfigEdit();

  // 初始化加载上传配置
  useEffect(() => {
    void queryUploadConfig();
  }, [queryUploadConfig]);

  // 回填上传配置表单
  useEffect(() => {
    if (uploadConfig) {
      form.setFieldsValue(uploadConfig);
    }
  }, [form, uploadConfig]);

  // 保存上传配置
  const handleSubmit = useCallback(
    async (values: DLNAUploadConfigEditRequest) => {
      const response = await editUploadConfig({ data: values });
      if (response?.data) {
        form.setFieldsValue(response.data);
      }
      message.success('上传配置已保存');
      void queryUploadConfig();
    },
    [editUploadConfig, form, queryUploadConfig],
  );

  return (
    <Panel>
      <PanelHeader>
        <Title>手机上传配置</Title>
        <Desc>默认保存到系统下载目录下的 yuanShareFile，可按需改为自定义目录。</Desc>
      </PanelHeader>
      <Form form={form} onFinish={handleSubmit} shouldShowFooter={false}>
        <FormBody>
          <Form.Item
            name="uploadDir"
            label="上传保存目录"
            rules={[{ required: true, message: '请选择上传保存目录' }]}
          >
            <FolderSelectInput placeholder="请选择手机上传文件保存目录" disabled={queryLoading || editLoading} />
          </Form.Item>
          <Form.Item
            name="maxFileSizeMB"
            label="单文件大小上限（MB）"
            rules={[{ required: true, message: '请输入单文件大小上限' }]}
          >
            <InputNumber min={1} precision={0} disabled={queryLoading || editLoading} style={{ width: '100%' }} />
          </Form.Item>
          <ActionRow>
            <Button htmlType="submit" type="primary" loading={editLoading} disabled={queryLoading}>
              保存配置
            </Button>
          </ActionRow>
        </FormBody>
      </Form>
    </Panel>
  );
};

const Panel = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 20px;
  border-radius: 20px;
  background: ${Color.White};
  border: 1px solid ${Color.BorderPrimary};
  box-shadow: 0 12px 28px rgba(44, 104, 255, 0.08);
`;

const PanelHeader = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const Title = styled.h3`
  margin: 0;
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.Bold};
  font-family: ${FontFamily.system};
  color: ${Color.TextColor};
`;

const Desc = styled.div`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
  line-height: 1.6;
`;

const FormBody = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 220px auto;
  gap: 12px;
  align-items: end;

  .ant-form-item {
    margin-bottom: 0;
  }

  @media (max-width: 920px) {
    grid-template-columns: 1fr;
  }
`;

const ActionRow = styled.div`
  display: flex;
  align-items: center;
  padding-bottom: 0;
`;
