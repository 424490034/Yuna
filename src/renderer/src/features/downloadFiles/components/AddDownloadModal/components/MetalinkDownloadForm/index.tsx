import React, { useCallback, useEffect } from 'react';
import { Button, message } from 'antd';
import { Form, FolderSelectInput } from '../../../../../../components/Form';
import { FormItemLabel } from '../../../../../../components/Form/FormItemLabel';
import { useAddMetalinkTask } from '../../../../../../apis/aria2/task';
import { useSystemFolderPaths } from '../../../../../../apis/computer/systemFolder';
import { SystemPathKeys } from '../../../../../../consts/systemFolder';
import { FileUpload } from '../FileUpload';
import type { UploadFile } from 'antd/es/upload/interface';
import type { RcFile } from 'antd/es/upload';

interface MetalinkDownloadFormProps {
  onSuccess: () => void;
}

interface FormData {
  metalinkFile?: UploadFile<RcFile>[];
  downloadDir?: string;
}

export const MetalinkDownloadForm: React.FC<MetalinkDownloadFormProps> = ({
  onSuccess,
}) => {
  const [form] = Form.useForm();

  const [{ loading }, addMetalinkTask] = useAddMetalinkTask({
    metalink: '',
    options: {},
  });

  const [{ data: systemPaths }] = useSystemFolderPaths();

  // 设置默认下载目录为系统 Downloads 文件夹
  useEffect(() => {
    if (systemPaths) {
      const downloadsPath = systemPaths.find(
        (path) => path.value === SystemPathKeys.Downloads
      )?.path;
      
      if (downloadsPath) {
        form.setFieldsValue({
          downloadDir: downloadsPath,
        });
      }
    }
  }, [systemPaths, form]);

  const fileToBase64 = useCallback((file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const result = reader.result as string;
        // 移除 data:application/metalink4+xml;base64, 前缀
        const base64 = result.split(',')[1];
        resolve(base64);
      };
      reader.onerror = (error) => reject(error);
    });
  }, []);

  const handleSubmit = useCallback(
    async (values: FormData) => {
      const hasFile = Array.isArray(values.metalinkFile) && values.metalinkFile.length > 0;
      if (!hasFile) {
        message.error('请选择 Metalink 文件');
        return;
      }

      try {
        const first = values.metalinkFile![0];
        const origin = first.originFileObj as File | undefined;
        if (!origin) {
          message.error('文件选择异常，请重新选择');
          return;
        }
        // 将 Metalink 文件转换为 Base64
        const metalinkBase64 = await fileToBase64(origin);

        // 构建请求参数
        const requestData = {
          metalink: metalinkBase64,
          options: {
            ...(values.downloadDir && { dir: values.downloadDir }),
          },
        };

        const response = await addMetalinkTask({
          data: requestData,
        });
        if (!Array.isArray(response.data) || response.data.length === 0) {
          throw new Error('接口未返回有效任务GID');
        }
        message.success('Metalink 下载任务添加成功');

        // 重置表单
        form.resetFields();
        onSuccess();
      } catch (err) {
        message.error(
          `添加 Metalink 下载任务失败：${(err as Error).message || '请重试'}`,
        );
      }
    },
    [addMetalinkTask, form, onSuccess, fileToBase64],
  );

  return (
    <Form
      form={form}
      layout="vertical"
      shouldShowFooter={false}
      onFinish={handleSubmit}
      style={{
        width: '100%',
      }}
    >
      <Form.Item
        name="metalinkFile"
        label={<FormItemLabel text="Metalink 文件" />}
        rules={[{ required: true, message: '请选择 Metalink 文件' }]}
      >
        <FileUpload
          accept=".metalink,.meta4"
          placeholder="请选择 .metalink 或 .meta4 文件"
        />
      </Form.Item>

      <Form.Item name="downloadDir" label={<FormItemLabel text="下载目录" />}> 
        <FolderSelectInput placeholder="选择下载保存目录，不填则使用默认目录" />
      </Form.Item>

      <div
        style={{
          padding: '12px',
          backgroundColor: '#f6f8fa',
          borderRadius: '6px',
          marginBottom: '16px',
          fontSize: '14px',
          color: '#666',
        }}
      >
        <strong>关于 Metalink：</strong>
        <br />
        Metalink 是一种元数据文件格式，包含了文件的下载链接、校验和等信息，
        支持多源下载和断点续传，提供更可靠的下载体验。
      </div>

      <Form.Item style={{ marginBottom: 0, textAlign: 'right' }}>
        <Button type="primary" htmlType="submit" loading={loading}>
          添加 Metalink 下载
        </Button>
      </Form.Item>
    </Form>
  );
};
