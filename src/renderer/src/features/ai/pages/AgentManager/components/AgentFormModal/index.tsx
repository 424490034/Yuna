// info 智能体新增/编辑表单弹窗 — 4-Tab 布局，覆盖 AgentConfig 全部字段
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Form, Tabs, Button } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import { Modal } from '../../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../../utils/windowContainer';
import { useMessage } from '../../../../../../hooks/useMessage';
import { SmartGenerateModal } from '../SmartGenerateModal';
import { useSubagentAvailableTools } from '../../../../../../apis/aiRuntime/subagent';
import type { SubagentGenerateResult } from '../../../../../../apis/aiRuntime/subagent';
import { useMcpList } from '../../../../../../apis/aiRuntime/mcp';
import type { McpServerConfig } from '../../../../../../../../main/utils/aiRuntime/mcp/types';
import { useModelsCatalog } from '../../../../../openclaw/apis/model';
import type { ModelCatalogItem } from '../../../../../openclaw/apis/model';
import styled from 'styled-components';
import { Color } from '../../../../../../styles/Color';
import type { AgentConfig, CreateCustomSubagentParams, PermissionMode } from '../../../../../../../../main/utils/aiRuntime/agents/subagents/types';
import { BasicTab } from './BasicTab';
import { PromptTab } from './PromptTab';
import { ToolsTab } from './ToolsTab';
import { AdvancedTab } from './AdvancedTab';

const ContentWrapper = styled.div`
  width: 100%;
`;

const StyledTabs = styled(Tabs)`
  .ant-tabs-content-holder {
    min-height: 360px;
  }

  .ant-tabs-tabpane {
    max-height: 400px;
    overflow-y: auto;
    padding-right: 4px;
  }
`;

const FooterBar = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 16px;
  border-top: 1px solid ${Color.BorderColorTwo};
  margin-top: 16px;
  flex-shrink: 0;
`;

// info 旧路由残留提示（智能生成/可用工具暂无 yuna 等价通道）
const LegacyRouteHint = styled.span`
  align-self: center;
  margin-right: auto;
  font-size: 11px;
  color: ${Color.TextDesc};
`;

// info 将 Form.List 的 envVars 数组转换为 Record<string, string>
const envVarsArrayToRecord = (arr?: { key: string; value: string }[]): Record<string, string> | undefined => {
  if (!arr || arr.length === 0) return undefined;
  const record: Record<string, string> = {};
  for (const item of arr) {
    if (item.key) {
      record[item.key] = item.value ?? '';
    }
  }
  return record;
};

// info 将 Record<string, string> 转换为 Form.List 的 envVars 数组
const envVarsRecordToArray = (record?: Record<string, string>): { key: string; value: string }[] => {
  if (!record) return [];
  return Object.entries(record).map(([key, value]) => ({ key, value }));
};

interface AgentFormModalProps {
  open: boolean;
  // info 编辑对象（yuna 源额外携带 slug/tools 供表单回显）
  editAgent?: AgentConfig & { slug?: string; tools?: string[] };
  // info 初始激活 Tab（basic/prompt/tools/advanced），默认 basic
  initialTab?: string;
  onClose: () => void;
  onSubmit: (values: CreateCustomSubagentParams, agentId?: string) => Promise<void>;
}

export const AgentFormModal: React.FC<AgentFormModalProps> = ({
  open,
  editAgent,
  initialTab = 'basic',
  onClose,
  onSubmit,
}) => {
  const [form] = Form.useForm();
  const isEdit = !!editAgent;
  const [smartOpen, setSmartOpen] = useState(false);
  // info 提交进行中（按钮 loading 与防重复提交）
  const [submitting, setSubmitting] = useState(false);
  // info 提交失败提示
  const { error: errorToast } = useMessage();
  // info 当前激活 Tab（受控，支持外部指定初始 Tab；tools.* 子页统一归一到 tools）
  const [activeTab, setActiveTab] = useState(() => {
    const requested = initialTab.split('.')[0];
    if (
      requested === 'basic' ||
      requested === 'prompt' ||
      requested === 'tools' ||
      requested === 'advanced'
    ) {
      return requested;
    }
    return 'basic';
  });

  // info 动态获取可用工具列表
  const [toolsResult] = useSubagentAvailableTools();
  const toolsLoading = toolsResult?.loading ?? false;
  const availableTools = useMemo(
    () => (toolsResult?.data?.data?.tools ?? []).map((t: { name: string }) => ({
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

  // info 动态获取模型目录列表
  const [catalogResult, fetchCatalog] = useModelsCatalog();
  const catalogLoading = catalogResult?.loading ?? false;
  const modelOptions = useMemo(
    () => {
      const models = catalogResult?.data?.result ?? [];
      const seen = new Set<string>();
      return models
        .filter((m: ModelCatalogItem) => {
          if (seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        })
        .sort((a: ModelCatalogItem, b: ModelCatalogItem) => {
          const ap = a.provider ?? '';
          const bp = b.provider ?? '';
          if (ap !== bp) return ap.localeCompare(bp);
          return (a.name ?? a.id).localeCompare(b.name ?? b.id);
        })
        .map((m: ModelCatalogItem) => ({
          label: `${m.name || m.id}${m.provider ? ` (${m.provider})` : ''}`,
          value: m.id,
        }));
    },
    [catalogResult],
  );

  useEffect(() => {
    if (open) {
      // info 弹窗打开时拉取模型目录
      fetchCatalog();

      if (editAgent) {
        form.setFieldsValue({
          // Basic Tab
          avatar: editAgent.avatar || '🤖',
          name: editAgent.name,
          slug: editAgent.slug || editAgent.id.replace(/^custom:/, ''),
          description: editAgent.description || '',
          modelRef: editAgent.modelRef || '',
          planModelRef: editAgent.planModelRef || '',
          smallModelRef: editAgent.smallModelRef || '',
          callableAsSubagent: editAgent.callableAsSubagent ?? true,
          apiCallable: editAgent.apiCallable ?? false,
          permissionMode: editAgent.permissionMode || 'default',
          heartbeatEnabled: editAgent.heartbeatEnabled ?? false,
          heartbeatInterval: editAgent.heartbeatInterval || 30,
          // Prompt Tab
          systemPrompt: editAgent.systemPrompt,
          whenToCall: editAgent.whenToCall,
          workingMemory: editAgent.memory?.workingMemory ?? true,
          observationalMemory: editAgent.memory?.observationalMemory ?? true,
          semanticRecall: editAgent.memory?.semanticRecall ?? false,
          lastMessages: editAgent.memory?.lastMessages ?? 50,
          // Tools Tab
          disabledTools: editAgent.disabledTools || [],
          mcps: editAgent.mcps || [],
          // Advanced Tab
          envVars: envVarsRecordToArray(editAgent.envVars),
          maxTurns: editAgent.maxTurns ?? undefined,
        });
      } else {
        form.resetFields();
        form.setFieldsValue({
          // Basic Tab defaults
          avatar: '🤖',
          callableAsSubagent: true,
          apiCallable: false,
          permissionMode: 'default',
          heartbeatEnabled: false,
          heartbeatInterval: 30,
          // Prompt Tab defaults
          workingMemory: true,
          observationalMemory: true,
          semanticRecall: false,
          lastMessages: 50,
          // Tools Tab defaults
          disabledTools: [],
          mcps: [],
          // Advanced Tab defaults
          envVars: [],
          maxTurns: undefined,
        });
      }
    }
  }, [open, editAgent, form, fetchCatalog]);

  // info 智能生成结果回填到表单（编辑态不覆盖不可改的 slug）
  const handleGenerated = useCallback((result: SubagentGenerateResult) => {
    form.setFieldsValue({
      name: result.name,
      systemPrompt: result.systemPrompt,
      whenToCall: result.whenToCall,
      ...(isEdit ? {} : { slug: result.slug }),
    });
  }, [form, isEdit]);

  // info 关闭弹窗：提交期间禁止关闭，避免请求结果丢失
  const handleCancel = useCallback(() => {
    if (!submitting) {
      onClose();
    }
  }, [onClose, submitting]);

  // info antd Form.onFinish 类型为 Record<string, unknown>，内部用 as 转换到具体类型
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleFinish = async (values: any) => {
    if (submitting) {
      return;
    }
    const params: CreateCustomSubagentParams = {
      // Basic
      name: values.name as string,
      slug: values.slug as string,
      avatar: (values.avatar as string) || '🤖',
      description: (values.description as string) || undefined,
      modelRef: (values.modelRef as string) || null,
      planModelRef: (values.planModelRef as string) || null,
      smallModelRef: (values.smallModelRef as string) || null,
      callableAsSubagent: values.callableAsSubagent as boolean,
      apiCallable: (values.apiCallable as boolean) ?? false,
      permissionMode: (values.permissionMode as PermissionMode) || 'plan',
      heartbeatEnabled: (values.heartbeatEnabled as boolean) ?? false,
      heartbeatInterval: values.heartbeatEnabled ? ((values.heartbeatInterval as number) || 30) : undefined,
      // Prompt
      systemPrompt: (values.systemPrompt as string) || '',
      whenToCall: values.whenToCall as string,
      memory: {
        workingMemory: (values.workingMemory as boolean) ?? true,
        observationalMemory: (values.observationalMemory as boolean) ?? true,
        semanticRecall: (values.semanticRecall as boolean) ?? false,
        lastMessages: (values.lastMessages as number) ?? 50,
      },
      // Tools
      disabledTools: (values.disabledTools as string[]) || [],
      mcps: (values.mcps as string[]) || [],
      // Advanced
      envVars: envVarsArrayToRecord(values.envVars as { key: string; value: string }[]) ?? {},
      maxTurns: (values.maxTurns as number) ?? undefined,
    };
    // info 提交期间 loading，失败保持弹窗并给出可见提示
    setSubmitting(true);
    try {
      await onSubmit(params, editAgent?.id);
    } catch (err) {
      errorToast(`保存失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setSubmitting(false);
    }
  };

  const tabItems = [
    {
      key: 'basic',
      label: '基础信息',
      children: (
        <BasicTab
          form={form}
          modelOptions={modelOptions}
          catalogLoading={catalogLoading}
          isEdit={isEdit}
        />
      ),
    },
    {
      key: 'prompt',
      label: '提示词',
      children: <PromptTab />,
    },
    {
      key: 'tools',
      label: '工具',
      children: (
        <ToolsTab
          form={form}
          availableTools={availableTools}
          toolsLoading={toolsLoading}
          mcpServerOptions={mcpServerOptions}
          mcpLoading={mcpLoading}
        />
      ),
    },
    {
      key: 'advanced',
      label: '高级',
      children: <AdvancedTab />,
    },
  ];

  return (
    <Modal
      title={isEdit ? '编辑智能体' : '添加智能体'}
      open={open}
      onCancel={handleCancel}
      mask={{ closable: !submitting }}
      footer={false}
      width={640}
      getContainer={() => getAiWindowContainer()}
    >
      <ContentWrapper>
        <Form form={form} layout="vertical" onFinish={handleFinish}>
          <StyledTabs
            activeKey={activeTab}
            onChange={setActiveTab}
            items={tabItems}
          />

          {/* info 底部固定按钮栏 */}
          <FooterBar>
            <Button
              icon={<ThunderboltOutlined />}
              disabled={submitting}
              onClick={() => setSmartOpen(true)}
            >
              智能生成
            </Button>
            <LegacyRouteHint data-testid="legacy-subagent-route-hint">
              智能生成与可用工具仍走旧 /ai/subagent 路由
            </LegacyRouteHint>
            <div style={{ flex: 1 }} />
            <Button disabled={submitting} onClick={handleCancel}>取消</Button>
            <Button type="primary" htmlType="submit" loading={submitting}>
              {isEdit ? '保存' : '添加'}
            </Button>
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