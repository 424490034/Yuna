import React, { useCallback, useEffect } from 'react';
import { Button, message } from 'antd';
import {
  Form,
  Input,
  FolderSelectInput,
} from '../../../../../../components/Form';
import { FormItemLabel } from '../../../../../../components/Form/FormItemLabel';
import { useAddUriTask } from '../../../../../../apis/aria2/task';
import { useSystemFolderPaths } from '../../../../../../apis/computer/systemFolder';
import { SystemPathKeys } from '../../../../../../consts/systemFolder';
import { NUMBER_REGEX } from '../../../../../../consts/regex';

interface UriDownloadFormProps {
  onSuccess: () => void;
}

interface FormData {
  uri: string;
  outs: string;
  downloadDir: string;
  maxConnectionPerServer: string;
  split: string;
}

export const UriDownloadForm: React.FC<UriDownloadFormProps> = ({
  onSuccess,
}) => {
  const [form] = Form.useForm();

  const [{ loading }, addUriTask] = useAddUriTask({
    uris: [],
    options: {},
  });

  const [{ data: systemPaths }] = useSystemFolderPaths();

  // 从URL中提取文件名的函数
  const extractFilenameFromUrl = useCallback((url: string): string => {
    try {
      const urlObj = new URL(url);

      // 优先从URL参数中查找文件名
      const searchParams = urlObj.searchParams;

      // 检查常见的文件名参数
      const filenameParams = [
        'filename',
        'response-content-disposition',
        'rscd',
      ];

      for (const param of filenameParams) {
        const paramValue = searchParams.get(param);
        if (paramValue) {
          // 处理 Content-Disposition 格式: attachment; filename=xxx
          if (paramValue.includes('filename=')) {
            const match = paramValue.match(/filename[*]?=([^;]+)/);
            if (match) {
              let filename = match[1].trim();
              // 移除引号
              filename = filename.replace(/^["']|["']$/g, '');
              if (filename && filename.includes('.')) {
                return decodeURIComponent(filename);
              }
            }
          }
          // 直接作为文件名
          else if (paramValue.includes('.')) {
            return decodeURIComponent(paramValue);
          }
        }
      }

      // 从路径中提取文件名
      const pathname = urlObj.pathname;
      const segments = pathname
        .split('/')
        .filter((segment) => segment.length > 0);
      const lastSegment = segments[segments.length - 1];

      if (lastSegment && lastSegment.includes('.')) {
        // 解码URL编码的文件名
        return decodeURIComponent(lastSegment);
      }

      // 如果没有找到文件名，返回空字符串
      return '';
    } catch {
      // URL解析失败，返回空字符串
      return '';
    }
  }, []);

  // 从文件名中提取文件扩展名
  const getFileExtension = useCallback((filename: string): string => {
    const lastDotIndex = filename.lastIndexOf('.');
    if (lastDotIndex > 0 && lastDotIndex < filename.length - 1) {
      return filename.substring(lastDotIndex);
    }
    return '';
  }, []);

  // 确保文件名有正确的扩展名
  const ensureFileExtension = useCallback(
    (filename: string, originalUrl: string): string => {
      if (!filename) return filename;

      // 如果文件名已经有扩展名，直接返回
      if (getFileExtension(filename)) {
        return filename;
      }

      // 从原始URL中提取扩展名
      const urlFilename = extractFilenameFromUrl(originalUrl);
      const urlExtension = getFileExtension(urlFilename);

      if (urlExtension) {
        return filename + urlExtension;
      }

      return filename;
    },
    [getFileExtension, extractFilenameFromUrl],
  );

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

  // 监听URI变化，自动解析文件名
  const handleUriChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const uri = e.target.value.trim();

      if (uri) {
        const filename = extractFilenameFromUrl(uri);
        if (filename) {
          // 移除扩展名，只保留文件名部分
          const nameWithoutExt =
            filename.substring(0, filename.lastIndexOf('.')) || filename;
          form.setFieldsValue({
            outs: nameWithoutExt,
          });
        }
      } else {
        // 清空URI时，也清空输出文件名
        form.setFieldsValue({
          outs: '',
        });
      }
    },
    [form, extractFilenameFromUrl],
  );

  const handleSubmit = useCallback(
    async (values: FormData) => {
      if (!values.uri?.trim()) {
        message.error('请输入下载链接');
        return;
      }

      try {
        const uri = values.uri.trim();

        // 构建请求参数
        let finalOuts: string[] | undefined;
        if (values.outs?.trim()) {
          // 确保输出文件名有正确的扩展名
          const finalFilename = ensureFileExtension(values.outs.trim(), uri);
          finalOuts = [finalFilename];
        }

        const requestData = {
          uris: [uri],
          outs: finalOuts,
          options: {
            ...(values.downloadDir && {
              dir: values.downloadDir,
            }),
            ...(values.maxConnectionPerServer && {
              'max-connection-per-server': values.maxConnectionPerServer,
            }),
            ...(values.split && {
              split: values.split,
            }),
          },
        };

        const response = await addUriTask({
          data: requestData,
        });
        if (!Array.isArray(response.data) || response.data.length === 0) {
          throw new Error('接口未返回有效任务GID');
        }
        message.success('URI 下载任务添加成功');

        // 重置表单
        form.resetFields();
        onSuccess();
      } catch (err) {
        message.error(
          `添加下载任务失败：${(err as Error).message || '请重试'}`,
        );
      }
    },
    [addUriTask, form, onSuccess, ensureFileExtension],
  );

  return (
    <Form
      form={form}
      layout="vertical"
      shouldShowFooter={false}
      onFinish={handleSubmit}
      initialValues={{
        maxConnectionPerServer: '16',
        split: '5',
      }}
      style={{
        width: '100%',
      }}
    >
      <Form.Item
        name="uri"
        label={<FormItemLabel text="下载链接" />}
        rules={[{ required: true, message: '请输入下载链接' }]}
      >
        <Input
          placeholder="请输入下载链接，支持 HTTP/HTTPS"
          onChange={handleUriChange}
        />
      </Form.Item>

      <Form.Item name="outs" label={<FormItemLabel text="输出文件名" />}>
        <Input placeholder="可选，不填则使用默认文件名" />
      </Form.Item>

      <Form.Item name="downloadDir" label={<FormItemLabel text="下载目录" />}>
        <FolderSelectInput placeholder="选择下载保存目录，不填则使用默认目录" />
      </Form.Item>

      <Form.Item
        name="maxConnectionPerServer"
        label={<FormItemLabel text="每服务器最大连接数" />}
        rules={[
          {
            pattern: NUMBER_REGEX.CONNECTION_COUNT,
            message: '请输入有效的连接数（1-1000）',
          },
        ]}
      >
        <Input placeholder="1-1000，默认 16" />
      </Form.Item>

      <Form.Item
        name="split"
        label={<FormItemLabel text="分片数量" />}
        rules={[
          {
            pattern: NUMBER_REGEX.SPLIT_COUNT,
            message: '请输入有效的分片数（1-1000）',
          },
        ]}
      >
        <Input placeholder="1-1000，默认 5" />
      </Form.Item>

      <Form.Item style={{ marginBottom: 0, textAlign: 'right' }}>
        <Button type="primary" htmlType="submit" loading={loading}>
          添加 URI 下载
        </Button>
      </Form.Item>
    </Form>
  );
};
