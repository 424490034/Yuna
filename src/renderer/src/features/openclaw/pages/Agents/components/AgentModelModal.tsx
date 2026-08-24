/**
 * Agent 模型设置弹框组件
 */
import { useState, useEffect, useMemo } from 'react';
import { LoadingOutlined } from '@ant-design/icons';
import { Modal } from '../../../../../components/Modal';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { ConfirmDialog } from '../../../components/ui/confirm-dialog';
import { useProviderStore } from '../../../stores/providers';
import { useAgentsStore } from '../../../stores/agents';
import { useAgentEdit } from '../../../apis/agent';
import { useMessage } from '../../../../../hooks/useMessage';
import type { AgentSummary } from '../../../types/agent';
import { buildRuntimeProviderOptions, splitModelRef } from '../../../lib/model-options';

const inputClasses =
  'h-[44px] rounded-xl font-mono text-[13px] bg-muted border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground placeholder:text-foreground/40';
const selectClasses =
  'h-[44px] w-full rounded-xl font-mono text-[13px] bg-muted border border-border focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:border-blue-500 shadow-sm transition-all text-foreground px-3';

interface AgentModelModalProps {
  open: boolean;
  agent: AgentSummary;
  onClose: () => void;
}


export function AgentModelModal({
  open,
  agent,
  onClose,
}: AgentModelModalProps) {
  const { success, error } = useMessage();
  const providerAccounts = useProviderStore((state) => state.accounts);
  const providerStatuses = useProviderStore((state) => state.statuses);
  const providerVendors = useProviderStore((state) => state.vendors);
  const providerDefaultAccountId = useProviderStore(
    (state) => state.defaultAccountId,
  );
  const defaultModelRef = useAgentsStore((s) => s.defaultModelRef);
  const [, editAgentRefetch] = useAgentEdit();
  const [selectedRuntimeProviderKey, setSelectedRuntimeProviderKey] =
    useState('');
  const [modelIdInput, setModelIdInput] = useState('');
  const [savingModel, setSavingModel] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);

  const runtimeProviderOptions = useMemo(
    () => buildRuntimeProviderOptions(providerAccounts, providerStatuses, providerVendors, providerDefaultAccountId),
    [providerAccounts, providerDefaultAccountId, providerStatuses, providerVendors],
  );

  useEffect(() => {
    if (!open) return;
    const override = splitModelRef(agent.overrideModelRef);
    if (override) {
      setSelectedRuntimeProviderKey(override.providerKey);
      setModelIdInput(override.modelId);
      return;
    }

    const effective = splitModelRef(agent.modelRef || defaultModelRef);
    if (effective) {
      setSelectedRuntimeProviderKey(effective.providerKey);
      setModelIdInput(effective.modelId);
      return;
    }

    setSelectedRuntimeProviderKey(
      runtimeProviderOptions[0]?.runtimeProviderKey || '',
    );
    setModelIdInput('');
  }, [
    open,
    agent.modelRef,
    agent.overrideModelRef,
    defaultModelRef,
    runtimeProviderOptions,
  ]);

  const selectedProvider =
    runtimeProviderOptions.find(
      (option) => option.runtimeProviderKey === selectedRuntimeProviderKey,
    ) || null;
  // info 当前提供商可选的全部模型 id（主 + 备用 + custom，供输入框下拉联想）
  const providerModelOptions = selectedProvider?.modelOptions ?? [];
  const trimmedModelId = modelIdInput.trim();
  const nextModelRef =
    selectedRuntimeProviderKey && trimmedModelId
      ? `${selectedRuntimeProviderKey}/${trimmedModelId}`
      : '';
  const normalizedDefaultModelRef = (defaultModelRef || '').trim();
  const isUsingDefaultModelInForm =
    Boolean(normalizedDefaultModelRef) &&
    nextModelRef === normalizedDefaultModelRef;
  const currentOverrideModelRef = (agent.overrideModelRef || '').trim();
  const desiredOverrideModelRef =
    nextModelRef && nextModelRef !== normalizedDefaultModelRef
      ? nextModelRef
      : null;
  const modelChanged =
    (desiredOverrideModelRef || '') !== currentOverrideModelRef;

  const handleRequestClose = () => {
    if (savingModel || modelChanged) {
      setShowCloseConfirm(true);
      return;
    }
    onClose();
  };

  const handleSaveModel = async () => {
    if (!selectedRuntimeProviderKey) {
      error('请选择模型提供商');
      return;
    }
    if (!trimmedModelId) {
      error('请输入模型 ID');
      return;
    }
    if (!modelChanged) return;
    if (!nextModelRef.includes('/')) {
      error('模型引用格式无效');
      return;
    }

    setSavingModel(true);
    try {
      const response = await editAgentRefetch({
        data: { agentId: agent.id, modelRef: desiredOverrideModelRef },
      });
      const responseData = response.data;
      if (responseData.success === false) {
        throw new Error(responseData.error || '更新模型失败');
      }
      success(desiredOverrideModelRef ? '模型已更新' : '模型已重置为默认');
      onClose();
    } catch (err) {
      error(`模型更新失败: ${String(err)}`);
    } finally {
      setSavingModel(false);
    }
  };

  const handleUseDefaultModel = () => {
    const parsedDefault = splitModelRef(normalizedDefaultModelRef);
    if (!parsedDefault) {
      setSelectedRuntimeProviderKey('');
      setModelIdInput('');
      return;
    }
    setSelectedRuntimeProviderKey(parsedDefault.providerKey);
    setModelIdInput(parsedDefault.modelId);
  };

  return (
    <>
      <Modal
        open={open}
        title="模型设置"
        footer={
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={handleUseDefaultModel}
              disabled={
                savingModel ||
                !normalizedDefaultModelRef ||
                isUsingDefaultModelInForm
              }
              className="h-9 text-[13px] font-medium rounded-full px-4 border-border bg-transparent hover:bg-muted shadow-none text-foreground/80 hover:text-foreground"
            >
              使用默认模型
            </Button>
            <Button
              variant="outline"
              onClick={onClose}
              className="h-9 text-[13px] font-medium rounded-full px-4 border-border bg-transparent hover:bg-muted shadow-none text-foreground/80 hover:text-foreground"
            >
              取消
            </Button>
            <Button
              onClick={() => void handleSaveModel()}
              disabled={
                savingModel ||
                !selectedRuntimeProviderKey ||
                !trimmedModelId ||
                !modelChanged
              }
              className="h-9 text-[13px] font-medium rounded-full px-4 shadow-none"
            >
              {savingModel ? (
                <LoadingOutlined
                  style={{ fontSize: 16 }}
                  className="animate-spin"
                />
              ) : (
                '保存'
              )}
            </Button>
          </div>
        }
        onCancel={handleRequestClose}
      >
        <div className="space-y-4 p-6 pt-4">
          <p className="text-[15px] text-foreground/70">
            为此 Agent 设置专用模型，默认模型: {defaultModelRef || '-'}
          </p>
          <div className="space-y-2">
            <Label
              htmlFor="agent-model-provider"
              className="text-[12px] text-foreground/70"
            >
              模型提供商
            </Label>
            <select
              id="agent-model-provider"
              value={selectedRuntimeProviderKey}
              onChange={(event) => {
                const nextProvider = event.target.value;
                setSelectedRuntimeProviderKey(nextProvider);
                if (!modelIdInput.trim()) {
                  const option = runtimeProviderOptions.find(
                    (candidate) =>
                      candidate.runtimeProviderKey === nextProvider,
                  );
                  setModelIdInput(option?.configuredModelId || '');
                }
              }}
              className={selectClasses}
            >
              <option value="">选择提供商</option>
              {runtimeProviderOptions.map((option) => (
                <option
                  key={option.runtimeProviderKey}
                  value={option.runtimeProviderKey}
                >
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label
              htmlFor="agent-model-id"
              className="text-[12px] text-foreground/70"
            >
              模型 ID
            </Label>
            <Input
              id="agent-model-id"
              list="agent-model-options"
              value={modelIdInput}
              onChange={(event) => setModelIdInput(event.target.value)}
              placeholder={
                selectedProvider?.modelIdPlaceholder ||
                selectedProvider?.configuredModelId ||
                '输入模型 ID'
              }
              className={inputClasses}
            />
            {providerModelOptions.length > 0 && (
              <datalist id="agent-model-options">
                {providerModelOptions.map((modelId) => (
                  <option key={modelId} value={modelId} />
                ))}
              </datalist>
            )}
          </div>
          {!!nextModelRef && (
            <p className="text-[12px] font-mono text-foreground/70 break-all">
              模型预览: {nextModelRef}
            </p>
          )}
          {runtimeProviderOptions.length === 0 && (
            <p className="text-[12px] text-amber-600 dark:text-amber-400">
              暂无可用的模型提供商，请先在设置中配置
            </p>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={showCloseConfirm}
        title="未保存的更改"
        message="您有未保存的更改，确定要关闭吗？"
        confirmLabel="放弃更改"
        cancelLabel="取消"
        onConfirm={() => {
          setShowCloseConfirm(false);
          onClose();
        }}
        onCancel={() => setShowCloseConfirm(false)}
      />
    </>
  );
}
