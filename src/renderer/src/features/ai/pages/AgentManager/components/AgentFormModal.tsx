// info 智能体新增/编辑表单弹窗 — 对齐 agent.md 第 12 章字段
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Form, Input, Select, Switch, Checkbox, Button, Divider, Radio } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import { Modal } from '../../../../../components/Modal';
import { SmartGenerateModal } from './SmartGenerateModal';
import { useSubagentAvailableTools } from '../../../../../apis/aiRuntime/subagent';
import type { SubagentGenerateResult } from '../../../../../apis/aiRuntime/subagent';
import { useMcpList } from '../../../../../apis/aiRuntime/mcp';
import type { McpServerConfig } from '../../../../../../../main/utils/aiRuntime/mcp/types';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import type { SubagentConfig, CreateCustomSubagentParams } from '../../../../../../../main/utils/aiRuntime/agents/subagents/types';
import type { FeatureAgentType } from '../../../../../../../main/utils/aiRuntime/core/agentLifecycle';

const { TextArea } = Input;

const ContentWrapper = styled.div`
  width: 100%;
`;

// info 表单滚动容器（最大高度 400px，超出滚动）
const ScrollForm = styled.div`
  max-height: 400px;
  overflow-y: auto;
  padding-right: 4px;
`;

// info 底部固定按钮栏
const FooterBar = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 16px;
  border-top: 1px solid ${Color.BorderColorTwo};
  margin-top: 16px;
  flex-shrink: 0;
`;

const Hint = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
`;

// info 主 Agent 类型选项（调用权限用）
const CALLER_AGENT_OPTIONS = [
  { label: 'system', value: 'system' },
  { label: 'edge', value: 'edge' },
  { label: 'wallpaper', value: 'wallpaper' },
  { label: 'desktop', value: 'desktop' },
  { label: 'terminal', value: 'terminal' },
];

interface AgentFormModalProps {
  open: boolean;
  editAgent?: SubagentConfig;
  onClose: () => void;
  onSubmit: (values: CreateCustomSubagentParams, agentId?: string) => Promise<void>;
}

export const AgentFormModal: React.FC<AgentFormModalProps> = ({
  open,
  editAgent,
  onClose,
  onSubmit,
}) => {
  const [form] = Form.useForm();
  const isEdit = !!editAgent;
  const [smartOpen, setSmartOpen] = useState(false);

  // info 动态获取可用工具列表
  const [toolsResult] = useSubagentAvailableTools();
  const toolsLoading = toolsResult?.loading ?? false;
  const availableTools = useMemo(
    () => (toolsResult?.data?.data?.tools ?? []).map((t) => ({
      label: t.name,
      value: t.name,
    })),
    [toolsResult],
  );

  // info 动态获取 MCP server 列表
  const [mcpResult] = useMcpList();
  const mcpLoading = mcpResult?.loading ?? false;
  const mcpServerOptions = useMemo(
    () => (mcpResult?.data?.data?.servers ?? []).map((s: McpServerConfig) => ({
      label: s.name,
      value: s.name,
    })),
    [mcpResult],
  );

  useEffect(() => {
    if (open) {
      if (editAgent) {
        form.setFieldsValue({
          name: editAgent.name,
          slug: editAgent.id.replace(/^custom:/, ''),
          systemPrompt: editAgent.systemPrompt,
          whenToCall: editAgent.whenToCall,
          tools: editAgent.tools,
          mcpServers: editAgent.mcpServers || [],
          mcpMode: editAgent.mcpMode || 'auto',
          modelRef: editAgent.modelRef || '',
          allowedCallers: editAgent.allowedCallers || [],
          workingMemory: editAgent.memory?.workingMemory ?? true,
          observationalMemory: editAgent.memory?.observationalMemory ?? true,
          semanticRecall: editAgent.memory?.semanticRecall ?? true,
        });
      } else {
        form.resetFields();
        form.setFieldsValue({
          tools: [],  // info 空 = 继承主 Agent 全部工具
          allowedCallers: [],
          mcpMode: 'auto',
          workingMemory: true,
          observationalMemory: true,
          semanticRecall: false,
        });
      }
    }
  }, [open, editAgent, form]);

  // info 智能生成结果回填到表单（编辑态不覆盖不可改的 slug）
  const handleGenerated = useCallback((result: SubagentGenerateResult) => {
    form.setFieldsValue({
      name: result.name,
      systemPrompt: result.systemPrompt,
      whenToCall: result.whenToCall,
      ...(isEdit ? {} : { slug: result.slug }),
    });
  }, [form, isEdit]);

  // info antd Form.onFinish 类型为 Record<string, unknown>，内部用 as 转换到具体类型
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleFinish = async (values: any) => {
    const params: CreateCustomSubagentParams = {
      name: values.name as string,
      slug: values.slug as string,
      systemPrompt: (values.systemPrompt as string) || '',
      whenToCall: values.whenToCall as string,
      tools: (values.tools as string[]) || [],
      mcpServers: (values.mcpServers as string[])?.length ? (values.mcpServers as string[]) : undefined,
      mcpMode: (values.mcpMode as CreateCustomSubagentParams['mcpMode']) || 'auto',
      modelRef: (values.modelRef as string) || null,
      allowedCallers: (values.allowedCallers as string[])?.length ? (values.allowedCallers as string[] as FeatureAgentType[]) : undefined,
      memory: {
        workingMemory: values.workingMemory as boolean,
        observationalMemory: values.observationalMemory as boolean,
        semanticRecall: values.semanticRecall as boolean,
      },
    };
    await onSubmit(params, editAgent?.id);
  };

  return (
    <Modal
      title={isEdit ? '编辑智能体' : '添加智能体'}
      open={open}
      onCancel={onClose}
      footer={false}
      width={640}
    >
      <ContentWrapper>
        <Form form={form} layout="vertical" onFinish={handleFinish}>
          {/* info 表单内容区（最大高度 400px，超出滚动） */}
          <ScrollForm>
            <Form.Item
              name="name"
              label="名称"
              rules={[{ required: true, message: '请输入名称' }, { max: 20, message: '不超过 20 字符' }]}
            >
              <Input placeholder="如 项目分析员" />
            </Form.Item>

            <Form.Item
              name="slug"
              label="英文标识名称"
              rules={[
                { required: true, message: '请输入英文标识' },
                { max: 50, message: '不超过 50 字符' },
                { pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/, message: '仅允许小写字母/数字/连字符' },
              ]}
            >
              <Input
                placeholder="project-analyzer"
                disabled={isEdit}
                addonBefore="custom:"
              />
            </Form.Item>

            <Form.Item
              name="whenToCall"
              label="何时调用"
              rules={[{ required: true, message: '请描述调用场景' }, { max: 5000, message: '不超过 5000 字符' }]}
            >
              <TextArea rows={3} placeholder="描述其他智能体调用本子智能体的合适场景和时机" />
            </Form.Item>

            <Form.Item
              name="systemPrompt"
              label="提示词（选填）"
              rules={[{ max: 10000, message: '不超过 10000 字符' }]}
            >
              <TextArea rows={4} placeholder="定义角色、语气、工作流程、工具偏好及规则规范" />
            </Form.Item>

            <Divider style={{ margin: '12px 0' }} />

            <Form.Item name="allowedCallers" label="调用权限（不选 = 全部主 Agent 可调）">
              <Checkbox.Group options={CALLER_AGENT_OPTIONS} />
              <Hint>选中哪些主 Agent 可调用本子智能体</Hint>
            </Form.Item>

            <Divider style={{ margin: '12px 0' }} />

            <Form.Item
              name="tools"
              label="工具白名单"
              rules={[{ required: true, type: 'array', min: 1, message: '至少选择 1 个工具' }]}
            >
              <Select
                mode="multiple"
                placeholder="选择工具（空 = 继承全部）"
                options={availableTools}
                maxTagCount={6}
                loading={toolsLoading}
              />
              <Hint>
                <Button
                  type="link"
                  size="small"
                  style={{ padding: 0 }}
                  onClick={() => {
                    const allValues = availableTools.map((o) => o.value);
                    const current = (form.getFieldValue('tools') as string[]) || [];
                    form.setFieldsValue({ tools: current.length === allValues.length ? [] : allValues });
                  }}
                >
                  {(form.getFieldValue('tools') as string[])?.length === availableTools.length ? '取消全选' : '全选'}
                </Button>
                — 空 = 继承主 Agent 全部工具
              </Hint>
            </Form.Item>

            <Form.Item name="mcpMode" label="MCP 模式">
              <Radio.Group>
                <Radio value="auto">自动 — 继承全部 MCP 工具</Radio>
                <Radio value="manual">手动 — 仅开放白名单内的 MCP 工具</Radio>
                <Radio value="disabled">禁用 — 不开放任何 MCP 工具</Radio>
              </Radio.Group>
            </Form.Item>

            <Form.Item name="mcpServers" label="MCP 服务器（选填）">
              <Select
                mode="multiple"
                placeholder={mcpServerOptions.length === 0 ? '暂无可选 MCP 服务器，请先添加' : '选择 MCP server'}
                options={mcpServerOptions}
                loading={mcpLoading}
                notFoundContent="暂无 MCP 服务器"
              />
            </Form.Item>
            <Hint>仅开放指定 MCP server 的工具给子智能体（空 = 继承全部）</Hint>

            <Divider style={{ margin: '12px 0' }} />

            <Form.Item name="modelRef" label="模型（选填，留空 = 继承主 Agent 当前模型）">
              <Select placeholder="继承主 Agent 当前模型" allowClear>
                <Select.Option value="">继承主 Agent</Select.Option>
              </Select>
            </Form.Item>

            <Divider style={{ margin: '12px 0' }} />

            <Form.Item label="记忆配置（Mastra Memory）">
              <Form.Item name="workingMemory" valuePropName="checked" noStyle>
                <Switch checkedChildren="工作记忆" unCheckedChildren="关闭" defaultChecked />
              </Form.Item>
              <Hint style={{ marginLeft: 8 }}>跨会话持久化用户偏好/目标</Hint>
            </Form.Item>
            <Form.Item name="observationalMemory" valuePropName="checked" noStyle>
              <Switch checkedChildren="观察记忆" unCheckedChildren="关闭" defaultChecked />
            </Form.Item>
            <Hint style={{ marginLeft: 8 }}>自动压缩长对话历史</Hint>
          </ScrollForm>

          {/* info 底部固定按钮栏 */}
          <FooterBar>
            <Button icon={<ThunderboltOutlined />} onClick={() => setSmartOpen(true)}>智能生成</Button>
            <div style={{ flex: 1 }} />
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" htmlType="submit">{isEdit ? '保存' : '添加'}</Button>
          </FooterBar>
        </Form>

        {/* info 智能生成弹框 */}
        <SmartGenerateModal
          open={smartOpen}
          onClose={() => setSmartOpen(false)}
          onGenerated={handleGenerated}
        />
      </ContentWrapper>
    </Modal>
  );
};
