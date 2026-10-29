// info 内置 MCP Server 的独立 API Key 配置弹窗
// info 每个需配置的内置 server 都有自己的配置弹窗

import React, { useCallback, useEffect, useMemo } from 'react';
import { Form, Input, Button, message } from 'antd';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useMcpBuiltinSettings,
  useMcpUpdateBuiltinSetting,
} from '../../../../../apis/aiRuntime/mcp';

// info 内容容器
const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info server 名称
const ServerTitle = styled.div`
  font-size: ${FontSize.XXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
`;

// info 配置描述
const DescText = styled.div`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  line-height: 1.6;
`;

// info 需配置 server 的标识与表单字段映射
interface BuiltinConfigFields {
  title: string;
  description: string;
  fields: Array<{
    name: string;
    label: string;
    placeholder: string;
    tooltip: string;
    isPassword?: boolean;
  }>;
  extractValues: (settings: BuiltinSettingsResponse) => Record<string, string>;
  buildPatch: (values: Record<string, string>) => Record<string, unknown>;
}

// info 内置 MCP 设置响应结构
interface BuiltinSettingsResponse {
  filesystem?: { allowedRoots?: string[] };
  fetch?: { timeoutMs?: number; maxContentLength?: number; allowPrivateNetwork?: boolean };
  memory?: { graphFilePath?: string };
  braveSearch?: { apiKey?: string };
  difyKnowledge?: { apiKey?: string; apiHost?: string };
  didiMcp?: { apiKey?: string };
}

const BUILTIN_CONFIG_MAP: Record<string, BuiltinConfigFields> = {
  'builtin.brave-search': {
    title: 'Brave 搜索',
    description: '通过 Brave Search API 进行网页搜索和本地搜索。填写 API Key 后该 server 将自动启动。',
    fields: [
      {
        name: 'apiKey',
        label: 'Brave Search API Key',
        placeholder: '输入 Brave Search API Key',
        tooltip: 'https://brave.com/search/api/',
        isPassword: true,
      },
    ],
    extractValues: (settings) => ({
      apiKey: settings.braveSearch?.apiKey ?? '',
    }),
    buildPatch: (values) => ({
      braveSearch: { apiKey: values.apiKey?.trim() ?? '' },
    }),
  },
  'builtin.dify-knowledge': {
    title: 'Dify 知识库',
    description: '连接 Dify 知识库进行知识检索和搜索。需要 API Key 和 API 地址。',
    fields: [
      {
        name: 'apiKey',
        label: 'Dify API Key',
        placeholder: '输入 Dify API Key',
        tooltip: 'Dify 应用设置 → API 访问 → API Secret',
        isPassword: true,
      },
      {
        name: 'apiHost',
        label: 'Dify API 地址',
        placeholder: 'https://api.dify.ai/v1',
        tooltip: '官方云: https://api.dify.ai/v1，自部署: http://your-host/v1',
      },
    ],
    extractValues: (settings) => ({
      apiKey: settings.difyKnowledge?.apiKey ?? '',
      apiHost: settings.difyKnowledge?.apiHost ?? '',
    }),
    buildPatch: (values) => ({
      difyKnowledge: {
        apiKey: values.apiKey?.trim() ?? '',
        apiHost: values.apiHost?.trim() ?? '',
      },
    }),
  },
  'builtin.didi-mcp': {
    title: '滴滴出行',
    description: '地图搜索、价格预估、订单管理、司机跟踪等出行服务（仅中国大陆可用）。',
    fields: [
      {
        name: 'apiKey',
        label: '滴滴出行 API Key',
        placeholder: '输入滴滴出行 API Key',
        tooltip: 'https://mcp.didichuxing.com',
        isPassword: true,
      },
    ],
    extractValues: (settings) => ({
      apiKey: settings.didiMcp?.apiKey ?? '',
    }),
    buildPatch: (values) => ({
      didiMcp: { apiKey: values.apiKey?.trim() ?? '' },
    }),
  },
  'builtin.memory': {
    title: '记忆',
    description: '知识图谱持久化记忆。默认使用程序数据目录，可自定义图谱文件路径。',
    fields: [
      {
        name: 'graphFilePath',
        label: '知识图谱文件路径',
        placeholder: '留空使用默认路径',
        tooltip: '空则使用默认路径（程序数据目录）',
      },
    ],
    extractValues: (settings) => ({
      graphFilePath: settings.memory?.graphFilePath ?? '',
    }),
    buildPatch: (values) => ({
      memory: { graphFilePath: values.graphFilePath?.trim() ?? '' },
    }),
  },
};

// info 组件 Props
interface BuiltinConfigDialogProps {
  open: boolean;
  builtinId: string;
  onClose: () => void;
  onSaved: () => void;
}

// info 内置 MCP Server 独立配置弹窗
export const BuiltinConfigDialog: React.FC<BuiltinConfigDialogProps> = ({
  open,
  builtinId,
  onClose,
  onSaved,
}) => {
  const [form] = Form.useForm();
  const [settingsResult] = useMcpBuiltinSettings();
  const [updateResult, updateSetting] = useMcpUpdateBuiltinSetting();
  const loading = Boolean(updateResult?.loading);

  const config = BUILTIN_CONFIG_MAP[builtinId];

  // info 当前设置数据
  const settings = useMemo(() => {
    const data = settingsResult?.data?.data as BuiltinSettingsResponse | undefined;
    return data;
  }, [settingsResult]);

  // info 回填表单
  useEffect(() => {
    if (open && settings && config) {
      const values = config.extractValues(settings);
      form.setFieldsValue(values);
    }
  }, [open, settings, form, config]);

  // info 提交保存
  const handleFinish = useCallback(
    async (values: Record<string, string>) => {
      if (!config) return;
      const patch = config.buildPatch(values);
      await updateSetting({ data: { patch } });
      message.success('配置已保存，重启应用后生效');
      onSaved();
      onClose();
    },
    [config, updateSetting, onSaved, onClose],
  );

  if (!config) return null;

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title={`配置 ${config.title}`}
      open={open}
      onCancel={onClose}
      footer={false}
      width={520}
    >
      <ContentWrapper>
        <ServerTitle>{config.title}</ServerTitle>
        <DescText>{config.description}</DescText>
        <Form form={form} layout="vertical" onFinish={handleFinish}>
          {config.fields.map((field) => (
            <Form.Item
              key={field.name}
              name={field.name}
              label={field.label}
              tooltip={field.tooltip}
            >
              {field.isPassword ? (
                <Input.Password placeholder={field.placeholder} />
              ) : (
                <Input placeholder={field.placeholder} />
              )}
            </Form.Item>
          ))}

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
              paddingTop: 12,
              borderTop: `1px solid ${Color.BorderColorTwo}`,
            }}
          >
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" htmlType="submit" loading={loading}>
              保存
            </Button>
          </div>
        </Form>
      </ContentWrapper>
    </Modal>
  );
};
