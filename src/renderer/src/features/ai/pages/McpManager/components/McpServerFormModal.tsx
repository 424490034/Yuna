// info MCP Server 添加/编辑表单弹窗
import React, { useEffect } from 'react';
import {
  Form,
  Input,
  Select,
  Switch,
  InputNumber,
  Button,
  Divider,
} from 'antd';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type {
  McpServerConfig,
  CreateMcpServerParams,
} from '../../../../../../../main/utils/aiRuntime/mcp/types';

// info 表单类型(与主进程 McpTransportType 保持一致,含 inMemory)
type McpTransportType = 'stdio' | 'sse' | 'streamableHttp' | 'inMemory';

// info 表单字段值
interface McpFormValues {
  name: string;
  transport: McpTransportType;
  command: string;
  args: string;
  env: string;
  baseUrl: string;
  headers: string;
  autoStart: boolean;
  autoApproveTools: string;
  isActive: boolean;
  shareWithOpenclaw: boolean;
  timeout: number;
}

// info 内容容器
const ContentWrapper = styled.div`
  width: 100%;
`;

// info 可滚动表单区域（最大高度400px，超出滚动）
const ScrollableFormBody = styled.div`
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
`;

// info 底部固定按钮区域
const FooterActions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid ${Color.BorderColorTwo};
  flex-shrink: 0;
`;

// info 提示文本
const Hint = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
`;

// info Props
interface McpServerFormModalProps {
  open: boolean;
  editServer?: McpServerConfig;
  // info 提交中（防重复提交）
  submitting?: boolean;
  onClose: () => void;
  onSubmit: (values: CreateMcpServerParams, serverId?: string) => Promise<void>;
}

export const McpServerFormModal: React.FC<McpServerFormModalProps> = ({
  open,
  editServer,
  submitting = false,
  onClose,
  onSubmit,
}) => {
  const [form] = Form.useForm<McpFormValues>();
  const isEdit = !!editServer;
  const transport = Form.useWatch('transport', form);

  // info 初始化表单
  useEffect(() => {
    if (open) {
      if (editServer) {
        form.setFieldsValue({
          name: editServer.name,
          transport: editServer.transport,
          command: editServer.command || '',
          args: editServer.args?.join(' ') || '',
          env: editServer.env ? JSON.stringify(editServer.env) : '',
          baseUrl: editServer.baseUrl || '',
          headers: editServer.headers ? JSON.stringify(editServer.headers) : '',
          autoStart: editServer.autoStart,
          autoApproveTools: editServer.autoApproveTools?.join(', ') || '',
          isActive: editServer.isActive,
          shareWithOpenclaw: editServer.shareWithOpenclaw,
          timeout: editServer.timeout || 30000,
        });
      } else {
        form.resetFields();
        form.setFieldsValue({
          transport: 'stdio',
          autoStart: false,
          isActive: true,
          shareWithOpenclaw: true,
          timeout: 30000,
        });
      }
    }
  }, [open, editServer, form]);

  // info 提交
  const handleFinish = async (values: McpFormValues) => {
    const params: CreateMcpServerParams = {
      name: values.name,
      transport: values.transport,
      autoStart: values.autoStart,
      autoApproveTools: values.autoApproveTools
        ? values.autoApproveTools
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : [],
      disabledTools: [],
      disabledAutoApproveTools: [],
      isTrusted: false,
      sortOrder: 0,
      isActive: values.isActive,
      shareWithOpenclaw: values.shareWithOpenclaw,
      timeout: values.timeout,
    };

    if (values.transport === 'stdio') {
      params.command = values.command;
      params.args = values.args ? values.args.split(/\s+/).filter(Boolean) : [];
      if (values.env) {
        try {
          params.env = JSON.parse(values.env);
        } catch {
          params.env = {};
        }
      }
    } else {
      params.baseUrl = values.baseUrl;
      if (values.headers) {
        try {
          params.headers = JSON.parse(values.headers);
        } catch {
          params.headers = {};
        }
      }
    }

    await onSubmit(params, editServer?.id);
  };

  return (
    <Modal
      getContainer={() => getAiWindowContainer()}
      title={isEdit ? '编辑 MCP Server' : '添加 MCP Server'}
      open={open}
      onCancel={onClose}
      footer={false}
      width={560}
    >
      <ContentWrapper>
        <Form form={form} layout="vertical" onFinish={handleFinish}>
          <ScrollableFormBody>
            {/* 基本信息 */}
            <Form.Item
              name="name"
              label="名称"
              rules={[{ required: true, message: '请输入 Server 名称' }]}
            >
              <Input placeholder="如 filesystem、brave-search" />
            </Form.Item>

            <Form.Item
              name="transport"
              label="传输类型"
              rules={[{ required: true }]}
            >
              <Select
                options={[
                  { label: 'stdio（本地命令行）', value: 'stdio' },
                  { label: 'SSE（Server-Sent Events）', value: 'sse' },
                  { label: 'Streamable HTTP', value: 'streamableHttp' },
                ]}
              />
            </Form.Item>

            <Divider style={{ margin: '12px 0' }} />

            {/* stdio 配置 */}
            {transport === 'stdio' && (
              <>
                <Form.Item
                  name="command"
                  label="命令"
                  rules={[{ required: true, message: '请输入执行命令' }]}
                >
                  <Input placeholder="npx -y @modelcontextprotocol/server-filesystem" />
                </Form.Item>
                <Form.Item name="args" label="参数">
                  <Input placeholder="/tmp（多个参数用空格分隔）" />
                </Form.Item>
                <Form.Item name="env" label="环境变量（JSON）">
                  <Input.TextArea rows={3} placeholder='{"KEY": "value"}' />
                </Form.Item>
              </>
            )}

            {/* SSE/HTTP 配置 */}
            {transport !== 'stdio' && (
              <>
                <Form.Item
                  name="baseUrl"
                  label="Base URL"
                  rules={[{ required: true, message: '请输入 server URL' }]}
                >
                  <Input placeholder="https://mcp.example.com/sse" />
                </Form.Item>
                <Form.Item name="headers" label="请求头（JSON）">
                  <Input.TextArea
                    rows={3}
                    placeholder='{"Authorization": "Bearer xxx"}'
                  />
                </Form.Item>
              </>
            )}

            <Divider style={{ margin: '12px 0' }} />

            {/* 高级配置 */}
            <Form.Item
              name="autoApproveTools"
              label="自动批准工具"
              extra={<Hint>白名单中的工具调用时将不需要用户审批</Hint>}
            >
              <Input placeholder="工具名用逗号分隔，如 read_file, list_directory" />
            </Form.Item>

            <Form.Item name="timeout" label="连接超时（毫秒）">
              <InputNumber min={5000} max={120000} style={{ width: '100%' }} />
            </Form.Item>

            <Form.Item
              name="autoStart"
              label="启动时自动连接"
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>

            <Form.Item
              name="isActive"
              label="启用/禁用"
              valuePropName="checked"
              extra={<Hint>禁用后不会自动连接</Hint>}
            >
              <Switch />
            </Form.Item>

            <Form.Item
              name="shareWithOpenclaw"
              label="共享给 OpenClaw"
              valuePropName="checked"
              extra={<Hint>开启后 OpenClaw 也能使用该 MCP 工具</Hint>}
            >
              <Switch />
            </Form.Item>
          </ScrollableFormBody>

          {/* 底部固定按钮 */}
          <FooterActions>
            <Button onClick={onClose} disabled={submitting}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={submitting}>
              {isEdit ? '保存' : '添加'}
            </Button>
          </FooterActions>
        </Form>
      </ContentWrapper>
    </Modal>
  );
};
