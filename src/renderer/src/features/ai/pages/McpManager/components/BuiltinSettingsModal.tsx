// info 内置 MCP Server 全局设置弹窗
// info 配置 filesystem 允许目录、fetch 超时、memory 图谱路径等参数

import React, { useCallback, useEffect, useMemo } from 'react';
import { Form, Input, InputNumber, Button, Divider, Tag, message, Switch } from 'antd';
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

// info 可滚动表单区域（最大高度400px，超出滚动）
const ScrollableFormBody = styled.div`
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
`;

// info 底部固定按钮
const FooterActions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid ${Color.BorderColorTwo};
  flex-shrink: 0;
`;

// info 区块标题
const SectionTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

// info 提示文本
const HintText = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  line-height: 1.6;
`;

// info 表单字段值
interface BuiltinSettingsFormValues {
  // info filesystem 允许目录(逗号分隔)
  filesystemRoots: string;
  // info fetch 超时
  fetchTimeoutMs: number;
  // info fetch 最大内容长度(KB)
  fetchMaxContentKB: number;
  // info fetch 是否放行内网/本地地址
  fetchAllowPrivateNetwork: boolean;
  // info memory 图谱文件路径
  memoryGraphFilePath: string;
  // info Brave Search API Key
  braveSearchApiKey: string;
  // info Dify API Key
  difyKnowledgeApiKey: string;
  // info Dify API 地址
  difyKnowledgeApiHost: string;
  // info 滴滴出行 API Key
  didiMcpApiKey: string;
}

// info 组件 Props
interface BuiltinSettingsModalProps {
  // info 是否打开
  open: boolean;
  // info 关闭回调
  onClose: () => void;
}

// info 内置 server 全局设置弹窗
export const BuiltinSettingsModal: React.FC<BuiltinSettingsModalProps> = ({
  open,
  onClose,
}) => {
  const [form] = Form.useForm<BuiltinSettingsFormValues>();
  const [settingsResult, settingsRefresh] = useMcpBuiltinSettings();
  const [updateResult, updateSetting] = useMcpUpdateBuiltinSetting();
  // info 提交中状态
  const loading = Boolean(updateResult?.loading);

  // info 当前设置数据
  const settings = useMemo(() => {
    const data = settingsResult?.data?.data as
      | {
          filesystem?: { allowedRoots?: string[] };
          fetch?: { timeoutMs?: number; maxContentLength?: number; allowPrivateNetwork?: boolean };
          memory?: { graphFilePath?: string };
          braveSearch?: { apiKey?: string };
          difyKnowledge?: { apiKey?: string; apiHost?: string };
          didiMcp?: { apiKey?: string };
        }
      | undefined;
    return data;
  }, [settingsResult]);

  // info 设置变更时回填表单
  useEffect(() => {
    if (open && settings) {
      form.setFieldsValue({
        filesystemRoots: (settings.filesystem?.allowedRoots || []).join('\n'),
        fetchTimeoutMs: settings.fetch?.timeoutMs ?? 30000,
        fetchMaxContentKB: Math.floor(
          (settings.fetch?.maxContentLength ?? 5242880) / 1024,
        ),
        fetchAllowPrivateNetwork: settings.fetch?.allowPrivateNetwork ?? false,
        memoryGraphFilePath: settings.memory?.graphFilePath ?? '',
        braveSearchApiKey: settings.braveSearch?.apiKey ?? '',
        difyKnowledgeApiKey: settings.difyKnowledge?.apiKey ?? '',
        difyKnowledgeApiHost: settings.difyKnowledge?.apiHost ?? '',
        didiMcpApiKey: settings.didiMcp?.apiKey ?? '',
      });
    }
  }, [open, settings, form]);

  // info 提交保存
  const handleFinish = useCallback(
    async (values: BuiltinSettingsFormValues) => {
      const roots = values.filesystemRoots
        .split('\n')
        .map((r) => r.trim())
        .filter(Boolean);
      await updateSetting({
        data: {
          patch: {
            filesystem: { allowedRoots: roots },
            fetch: {
              timeoutMs: values.fetchTimeoutMs,
              maxContentLength: values.fetchMaxContentKB * 1024,
              allowPrivateNetwork: values.fetchAllowPrivateNetwork,
            },
            memory: { graphFilePath: values.memoryGraphFilePath.trim() },
            braveSearch: { apiKey: values.braveSearchApiKey.trim() },
            difyKnowledge: {
              apiKey: values.difyKnowledgeApiKey.trim(),
              apiHost: values.difyKnowledgeApiHost.trim(),
            },
            didiMcp: { apiKey: values.didiMcpApiKey.trim() },
          },
        },
      });
      message.success('设置已保存,重启应用后生效');
      settingsRefresh();
      onClose();
    },
    [updateSetting, settingsRefresh, onClose],
  );

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title="内置 MCP 设置"
      open={open}
      onCancel={onClose}
      footer={false}
      width={560}
    >
      <ContentWrapper>
        <HintText>
          内置 server(filesystem / fetch / memory / sequentialthinking /
          python)开箱即用,不可删除。 brave-search / dify-knowledge / didi-mcp
          需配置 API Key 才会启动。 以下参数修改后
          <Tag color="orange" style={{ margin: '0 4px' }}>
            需重启生效
          </Tag>
          。
        </HintText>
        <Form form={form} layout="vertical" onFinish={handleFinish}>
          <ScrollableFormBody>
            <SectionTitle>文件系统 (filesystem)</SectionTitle>
            <Form.Item
              name="filesystemRoots"
              label="允许访问的目录(每行一个路径)"
              tooltip="空则使用默认值(用户文档目录)"
            >
              <Input.TextArea rows={3} placeholder="/Users/xxx/Documents" />
            </Form.Item>

            <Divider />

            <SectionTitle>网页抓取 (fetch)</SectionTitle>
            <Form.Item name="fetchTimeoutMs" label="请求超时(毫秒)">
              <InputNumber
                min={5000}
                max={120000}
                step={1000}
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item name="fetchMaxContentKB" label="最大内容长度(KB)">
              <InputNumber
                min={100}
                max={51200}
                step={100}
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item
              name="fetchAllowPrivateNetwork"
              label="允许访问内网/本地地址"
              valuePropName="checked"
              tooltip="默认关闭。开启后 fetch 工具可访问 127.0.0.1/localhost/192.168.x 等内网地址，用于联调本机服务；存在被诱导访问内网的风险(SSRF)，请谨慎开启"
            >
              <Switch />
            </Form.Item>

            <Divider />

            <SectionTitle>记忆 (memory)</SectionTitle>
            <Form.Item
              name="memoryGraphFilePath"
              label="知识图谱文件路径"
              tooltip="空则使用默认路径(程序数据目录)"
            >
              <Input placeholder="留空使用默认路径" />
            </Form.Item>

            <Divider />

            <SectionTitle>Brave 搜索 (brave-search)</SectionTitle>
            <HintText>
              需要 <Tag color="blue">BRAVE_API_KEY</Tag>，未配置时该 server
              不会启动。
            </HintText>
            <Form.Item
              name="braveSearchApiKey"
              label="Brave Search API Key"
              tooltip="https://brave.com/search/api/"
            >
              <Input.Password placeholder="输入 Brave Search API Key" />
            </Form.Item>

            <Divider />

            <SectionTitle>Dify 知识库 (dify-knowledge)</SectionTitle>
            <HintText>
              需要 <Tag color="blue">DIFY_KEY</Tag> + Dify API 地址，未配置时该
              server 不会启动。
            </HintText>
            <Form.Item
              name="difyKnowledgeApiKey"
              label="Dify API Key"
              tooltip="Dify 应用设置 → API 访问 → API Secret"
            >
              <Input.Password placeholder="输入 Dify API Key" />
            </Form.Item>
            <Form.Item
              name="difyKnowledgeApiHost"
              label="Dify API 地址"
              tooltip="官方云: https://api.dify.ai/v1，自部署: http://your-host/v1"
            >
              <Input placeholder="https://api.dify.ai/v1" />
            </Form.Item>

            <Divider />

            <SectionTitle>滴滴出行 (didi-mcp)</SectionTitle>
            <HintText>
              需要 <Tag color="blue">DIDI_API_KEY</Tag>，未配置时该 server
              不会启动。仅中国大陆可用。
            </HintText>
            <Form.Item
              name="didiMcpApiKey"
              label="滴滴出行 API Key"
              tooltip="https://mcp.didichuxing.com"
            >
              <Input.Password placeholder="输入滴滴出行 API Key" />
            </Form.Item>
          </ScrollableFormBody>

          <FooterActions>
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" htmlType="submit" loading={loading}>
              保存
            </Button>
          </FooterActions>
        </Form>
      </ContentWrapper>
    </Modal>
  );
};
