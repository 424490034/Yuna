import React, { useCallback, useEffect } from 'react';
import { Button, message } from 'antd';
import {
  Form,
  Input,
  TextArea,
  FolderSelectInput,
} from '../../../../../../components/Form';
import { FormItemLabel } from '../../../../../../components/Form/FormItemLabel';
import { useAddTorrentTask } from '../../../../../../apis/aria2/task';
import { useSystemFolderPaths } from '../../../../../../apis/computer/systemFolder';
import { SystemPathKeys } from '../../../../../../consts/systemFolder';
import { FileUpload } from '../FileUpload';
import type { UploadFile } from 'antd/es/upload/interface';
import type { RcFile } from 'antd/es/upload';

interface TorrentDownloadFormProps {
  onSuccess: () => void;
}

interface FormData {
  torrentFile?: UploadFile<RcFile>[];
  torrentUrl?: string;
  downloadDir?: string;
  uris?: string;
}

export const TorrentDownloadForm: React.FC<TorrentDownloadFormProps> = ({
  onSuccess,
}) => {
  const [form] = Form.useForm();

  const [{ loading }, addTorrentTask] = useAddTorrentTask({
    torrent: '',
    options: {},
  });

  const [{ data: systemPaths }] = useSystemFolderPaths();

  // 设置默认下载目录为系统 Downloads 文件夹
  useEffect(() => {
    if (systemPaths) {
      const downloadsPath = systemPaths.find(
        (path) => path.value === SystemPathKeys.Downloads,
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
        // 移除 data:application/x-bittorrent;base64, 前缀
        const base64 = result.split(',')[1];
        resolve(base64);
      };
      reader.onerror = (error) => reject(error);
    });
  }, []);

  const handleSubmit = useCallback(
    async (values: FormData) => {
      // 验证至少有一个输入方式
      const hasFile = Array.isArray(values.torrentFile) && values.torrentFile.length > 0;
      const hasUrl = !!values.torrentUrl && values.torrentUrl.trim().length > 0;
      if (!hasFile && !hasUrl) {
        message.error('请选择种子文件或输入种子链接');
        return;
      }

      try {
        let torrentData: string;

        if (hasFile) {
          const first = values.torrentFile![0];
          const origin = first.originFileObj as File | undefined;
          if (!origin) {
            message.error('文件选择异常，请重新选择');
            return;
          }
          // 使用种子文件，转换为 Base64
          torrentData = await fileToBase64(origin);
        } else {
          // 使用种子链接
          torrentData = (values.torrentUrl || '').trim();
        }

        // 解析额外的 URI（可选）
        const uris = values.uris
          ? values.uris
              .split('\n')
              .map((uri) => uri.trim())
              .filter((uri) => uri.length > 0)
          : undefined;

        // 构建请求参数
        const requestData = {
          torrent: torrentData,
          uris,
          options: {
            ...(values.downloadDir && values.downloadDir.length > 0
              ? { dir: values.downloadDir }
              : {}),
          },
        };

        const response = await addTorrentTask({
          data: requestData,
        });
        if (!Array.isArray(response.data) || response.data.length === 0) {
          throw new Error('接口未返回有效任务GID');
        }
        message.success('种子下载任务添加成功');

        // 重置表单
        form.resetFields();
        onSuccess();
      } catch (err) {
        message.error(
          `添加种子下载任务失败：${(err as Error).message || '请重试'}`,
        );
      }
    },
    [addTorrentTask, form, onSuccess, fileToBase64],
  );

  return (
    <Form
      form={form}
      layout="vertical"
      onFinish={handleSubmit}
      shouldShowFooter={false}
      style={{
        width: '100%',
      }}
    >
      <Form.Item name="torrentFile" label={<FormItemLabel text="种子文件" />}> 
        <FileUpload accept=".torrent" placeholder="请选择 .torrent 种子文件" />
      </Form.Item>

      <Form.Item name="torrentUrl" label={<FormItemLabel text="种子链接" />}> 
        <Input placeholder="请输入磁力链接（magnet:），HTTP/HTTPS 种子请先下载为文件" />
      </Form.Item>

      <Form.Item name="downloadDir" label={<FormItemLabel text="下载目录" />}> 
        <FolderSelectInput placeholder="选择下载保存目录，不填则使用默认目录" />
      </Form.Item>

      <Form.Item name="uris" label={<FormItemLabel text="额外下载链接" />}> 
        <TextArea
          placeholder="可选，额外的下载链接（如 HTTP/FTP 镜像）&#10;多个链接请换行分隔"
          rows={3}
        />
      </Form.Item>

      <Form.Item style={{ marginBottom: 0, textAlign: 'right' }}>
        <Button type="primary" htmlType="submit" loading={loading}>
          添加种子下载
        </Button>
      </Form.Item>
    </Form>
  );
};
