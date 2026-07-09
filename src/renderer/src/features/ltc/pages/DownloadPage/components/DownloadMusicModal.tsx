import React, { useCallback, useMemo, useEffect } from 'react';
import { Switch } from 'antd';
import styled from 'styled-components';
import { FolderSelectInput } from '../../../../../components/Form/FolderSelectInput';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useCallLTCTool,
  LTCOptions,
  LTCFormat,
  LTCPlatform,
  LTCMergeMode,
  useLTCConfigQuery,
} from '../../../../../apis/ltc';
import { Form, Input, Select } from '../../../../../components/Form';
import { Modal } from '../../../../../components/Modal';
import { useMessage } from '../../../../../hooks/useMessage';

interface DownloadMusicModalProps {
  open: boolean;
  onClose: () => void;
  url: string;
}

interface FormValues {
  outputFile: string;
  input: string;
  downloadOnly: boolean;
  format: LTCFormat;
  mergeMode: LTCMergeMode;
  platform: LTCPlatform;
  fileName?: string;
}

export const DownloadMusicModal: React.FC<DownloadMusicModalProps> = ({
  open,
  onClose,
  url,
}) => {
  const { error, success } = useMessage();
  const [form] = Form.useForm<FormValues>();
  const [{ loading }, callLTCToolFetch] = useCallLTCTool({} as LTCOptions);
  const [{ loading: queryLoading }, queryConfigFetch] = useLTCConfigQuery();

  // 从URL中提取歌曲ID
  const extractedInput = useMemo(() => {
    try {
      const urlObj = new URL(url);
      const hostname = urlObj.hostname;

      // 网易云音乐
      if (hostname.includes('163.com')) {
        const idIndex = url.indexOf('id=');
        if (idIndex !== -1) {
          const idStart = idIndex + 3; // 'id='.length
          const idEnd = url.indexOf('&', idStart);
          const id =
            idEnd !== -1
              ? url.substring(idStart, idEnd)
              : url.substring(idStart);
          return id;
        }
        return '';
      }

      // QQ音乐
      if (hostname.includes('qq.com')) {
        const pathname = urlObj.pathname;
        const songDetailMatch = pathname.match(/\/songDetail\/([^\\/]+)/);
        return songDetailMatch?.[1] || '';
      }

      return '';
    } catch (_error) {
      return '';
    }
  }, [url]);

  // 从URL中判断平台
  const detectedPlatform = useMemo((): LTCPlatform => {
    try {
      const urlObj = new URL(url);
      const hostname = urlObj.hostname;

      if (hostname.includes('163.com')) {
        return '163';
      }

      if (hostname.includes('qq.com')) {
        return 'qq';
      }

      return '163'; // 默认网易云
    } catch (_error) {
      return '163';
    }
  }, [url]);

  const initFetchConfig = useCallback(async () => {
    const { data } = await queryConfigFetch();

    const initData = {
      outputFile: data?.outputFile,
      downloadOnly: data?.downloadOnly ?? false,
      format: (data?.format ?? 'ass') as LTCFormat,
      mergeMode: (data?.mergeMode ?? 1) as LTCMergeMode,
      platform: detectedPlatform as LTCPlatform,
      input: extractedInput,
    };

    form.setFieldsValue(initData);
  }, [detectedPlatform, extractedInput, form, queryConfigFetch]);

  useEffect(() => {
    if (open) {
      // 初始化时查询当前默认配置
      initFetchConfig();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 处理表单提交
  const handleSubmit = useCallback(async () => {
    try {
      const values = await form.validateFields();

      const options: LTCOptions = {
        outputFile: values.outputFile,
        input: values.input,
        downloadOnly: values.downloadOnly,
        format: values.format,
        mergeMode: values.mergeMode,
        platform: values.platform,
        fileName: values.fileName,
      };

      const { data: result } = await callLTCToolFetch({
        data: options,
      });

      if (result.success) {
        success('歌词下载/转换成功！');
        onClose();
        form.resetFields();
      } else {
        error(result.error || '操作失败');
      }
    } catch (_err) {
      error('表单验证失败，请检查输入');
    }
  }, [form, callLTCToolFetch, success, onClose, error]);

  // 处理取消
  const handleCancel = useCallback(() => {
    form.resetFields();
    onClose();
  }, [form, onClose]);

  return (
    <StyledModal
      title="下载音乐歌词"
      open={open}
      onCancel={handleCancel}
      footer={null}
      width={600}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={handleSubmit}
        style={{
          width: '100%',
        }}
        submitProps={{
          loading: loading || queryLoading,
        }}
        cancelProps={{
          onClick: handleCancel,
          loading: loading || queryLoading,
        }}
      >
        <Form.Item
          label="歌曲来源"
          name="input"
          rules={[{ required: true, message: '请输入歌曲ID或歌词文件路径' }]}
        >
          <Input placeholder="歌曲ID或歌词文件路径" />
        </Form.Item>

        <Form.Item
          label="输出文件路径"
          name="outputFile"
          rules={[{ required: true, message: '请选择输出文件路径' }]}
        >
          <FolderSelectInput placeholder="选择保存位置" />
        </Form.Item>

        <Form.Item
          label="文件名"
          name="fileName"
          tooltip="可选，如果不填写则使用歌曲ID作为文件名"
        >
          <Input placeholder="自定义文件名（不含扩展名）" />
        </Form.Item>

        <Form.Item label="平台选择" name="platform">
          <Select
            options={[
              { value: '163', label: '网易云音乐' },
              { value: 'qq', label: 'QQ音乐' },
            ]}
          />
        </Form.Item>

        <Form.Item label="输出格式" name="format">
          <Select
            options={[
              { value: 'ass', label: 'ASS字幕格式' },
              { value: 'srt', label: 'SRT字幕格式' },
            ]}
          />
        </Form.Item>

        <Form.Item label="合并模式" name="mergeMode">
          <Select
            options={[
              { value: 1, label: '模式1 - 原文和译文分行显示' },
              { value: 2, label: '模式2 - 原文和译文同行显示' },
              { value: 3, label: '模式3 - 仅显示原文' },
            ]}
          />
        </Form.Item>

        <Form.Item
          label="仅下载歌词"
          name="downloadOnly"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>
      </Form>
    </StyledModal>
  );
};

const StyledModal = styled(Modal)`
  .ant-modal-header {
    background: ${Color.BackgroundPrimary};
    border-bottom: 1px solid ${Color.BorderPrimary};
  }

  .ant-modal-title {
    color: ${Color.TextPrimary};
    font-size: ${FontSize.Medium};
    font-weight: ${FontWeight.Medium};
  }

  .ant-modal-body {
    background: ${Color.BackgroundPrimary};
    padding: 24px;
  }

  .ant-form-item-label > label {
    color: ${Color.TextPrimary};
    font-size: ${FontSize.Small};
    font-weight: ${FontWeight.Medium};
  }
`;
