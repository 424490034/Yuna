// info 渠道变更 Hook：设置写入 + 运行时同步，失败回滚设置与本地状态
import { useCallback } from 'react';
import type {
  ChannelBindingParams,
  ChannelClearBindingParams,
  ChannelConfigParams,
  ChannelConnectParams,
  ChannelDeleteParams,
} from '../../../apis/channel';
import { integrationKey } from '../utils/botChannelSource';
import { applyChannelForm, patchBotIntegration, removeBotIntegrations } from '../utils/botChannelForm';
import { readErrorMessage } from './useChannelSource';
import type {
  ChannelConfigResponseData,
  MutationDeps,
  MutationInput,
} from './channelMutationTypes';
import {
  resolveChannelsShell,
  saveBotIntegrations,
  syncBotChannels,
} from '../utils/botChannelClient';

// info 变更操作集合
export interface ChannelMutationActions {
  saveConfig: (params: ChannelConfigParams) => Promise<ChannelConfigResponseData>;
  deleteChannel: (params: ChannelDeleteParams) => Promise<ChannelConfigResponseData>;
  bindAgent: (params: ChannelBindingParams) => Promise<ChannelConfigResponseData>;
  clearBinding: (params: ChannelClearBindingParams) => Promise<ChannelConfigResponseData>;
  connect: (params: ChannelConnectParams) => Promise<ChannelConfigResponseData>;
  disconnect: (params: ChannelConnectParams) => Promise<ChannelConfigResponseData>;
}

/**
 * 渠道变更 Hook
 * 所有写操作先落 settings.bots.integrations，再同步 Channels 运行时
 */
export function useChannelMutations(deps: MutationDeps): ChannelMutationActions {
  const {
    integrationsRef,
    statusOverridesRef,
    mutatingRef,
    setIntegrations,
    setStatusOverrides,
    setError,
    beginBusy,
    endBusy,
    load,
  } = deps;

  /* 执行设置写入 + 运行时同步，失败时回滚设置与本地状态 */
  const runMutation = useCallback(
    async (input: MutationInput): Promise<ChannelConfigResponseData> => {
      if (mutatingRef.current > 0) {
        return { success: false, error: '操作进行中' };
      }
      if (!beginBusy(input.actionKey)) {
        return { success: false, error: '操作进行中' };
      }
      const shell = resolveChannelsShell();
      if (!shell) {
        endBusy(input.actionKey);
        return { success: false, error: 'yuna 壳不可用' };
      }
      const previous = integrationsRef.current;
      const previousOverrides = statusOverridesRef.current;
      const override = input.override;
      mutatingRef.current += 1;
      let savedApplied = false;
      setIntegrations(input.next);
      integrationsRef.current = input.next;
      if (override) {
        setStatusOverrides((prev) => ({ ...prev, [override.key]: override.status }));
      }
      try {
        const saved = await saveBotIntegrations(shell, input.next);
        if (!saved.ok) {
          throw new Error(saved.error ?? '保存失败');
        }
        savedApplied = true;
        const synced = await syncBotChannels(shell, input.next);
        if (!synced.ok) {
          throw new Error(synced.error ?? '同步失败');
        }
        const failed = synced.results.find(
          (result) => input.targetIds.includes(result.id) && !result.ok,
        );
        if (failed) {
          throw new Error(failed.error ?? '同步失败');
        }
        const targetHasResult = synced.results.some((result) =>
          input.targetIds.includes(result.id),
        );
        if (input.failOnSkipped && synced.skipped > 0 && !targetHasResult) {
          throw new Error('配置未同步：凭证不完整');
        }
        await load();
        if (override) {
          setStatusOverrides((prev) => {
            const next = { ...prev };
            delete next[override.key];
            return next;
          });
        }
        return { success: true };
      } catch (err) {
        const message = readErrorMessage(err);
        setIntegrations(previous);
        integrationsRef.current = previous;
        setStatusOverrides(previousOverrides);
        setError(message);
        if (savedApplied) {
          await saveBotIntegrations(shell, previous);
          await syncBotChannels(shell, previous);
        }
        return { success: false, error: message };
      } finally {
        mutatingRef.current = Math.max(0, mutatingRef.current - 1);
        endBusy(input.actionKey);
      }
    },
    [
      integrationsRef,
      statusOverridesRef,
      mutatingRef,
      setIntegrations,
      setStatusOverrides,
      setError,
      beginBusy,
      endBusy,
      load,
    ],
  );

  /* 创建/更新 bot 集成 */
  const saveConfig = useCallback(
    async (params: ChannelConfigParams): Promise<ChannelConfigResponseData> => {
      const next = applyChannelForm(integrationsRef.current, params);
      const result = await runMutation({
        actionKey: integrationKey(params.channelType, params.accountId),
        next,
        targetIds: [params.accountId],
        failOnSkipped: true,
      });
      return result.success ? { ...result, id: params.accountId } : result;
    },
    [integrationsRef, runMutation],
  );

  /* 删除 bot 集成 */
  const deleteChannel = useCallback(
    async (params: ChannelDeleteParams): Promise<ChannelConfigResponseData> => {
      const removedIds = integrationsRef.current
        .filter(
          (item) =>
            item.platform === params.channelType &&
            (params.accountId === undefined || item.id === params.accountId),
        )
        .map((item) => item.id);
      if (removedIds.length === 0) {
        return { success: true };
      }
      const next = removeBotIntegrations(
        integrationsRef.current,
        params.channelType,
        params.accountId,
      );
      return runMutation({
        actionKey: params.accountId
          ? integrationKey(params.channelType, params.accountId)
          : params.channelType,
        next,
        targetIds: removedIds,
      });
    },
    [integrationsRef, runMutation],
  );

  /* 绑定 Agent（空 id 视为清除） */
  const bindAgent = useCallback(
    async (params: ChannelBindingParams): Promise<ChannelConfigResponseData> => {
      const next = patchBotIntegration(
        integrationsRef.current,
        params.channelType,
        params.accountId,
        { agentId: params.agentId },
      );
      return runMutation({
        actionKey: integrationKey(params.channelType, params.accountId),
        next,
        targetIds: [params.accountId],
      });
    },
    [integrationsRef, runMutation],
  );

  /* 清除 Agent 绑定 */
  const clearBinding = useCallback(
    async (params: ChannelClearBindingParams): Promise<ChannelConfigResponseData> => {
      return bindAgent({ ...params, agentId: '' });
    },
    [bindAgent],
  );

  /* 设置启停并同步运行时 */
  const setEnabled = useCallback(
    async (
      params: ChannelConnectParams,
      enabled: boolean,
    ): Promise<ChannelConfigResponseData> => {
      const key = integrationKey(params.channelType, params.accountId);
      const next = patchBotIntegration(
        integrationsRef.current,
        params.channelType,
        params.accountId,
        { enabled },
      );
      return runMutation({
        actionKey: key,
        next,
        targetIds: [params.accountId],
        override: { key, status: enabled ? 'connecting' : 'disconnected' },
      });
    },
    [integrationsRef, runMutation],
  );

  /* 连接渠道 */
  const connect = useCallback(
    (params: ChannelConnectParams) => setEnabled(params, true),
    [setEnabled],
  );

  /* 断开渠道 */
  const disconnect = useCallback(
    (params: ChannelConnectParams) => setEnabled(params, false),
    [setEnabled],
  );

  return { saveConfig, deleteChannel, bindAgent, clearBinding, connect, disconnect };
}
