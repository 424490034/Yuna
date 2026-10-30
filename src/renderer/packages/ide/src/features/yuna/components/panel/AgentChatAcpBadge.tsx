// info ACP 会话头徽标（T23）：五态连接状态 + dormant「立即唤醒」+ 模型/模式选择器（三态确认）
// info 内部订阅 acpStreamStore（绑定快照 + 草稿状态），无绑定会话整块不渲染

import { useEffect, useRef, useState } from 'react';
import { App, Popconfirm, Select, Switch } from 'antd';
import {
  getAcpVisibleThreadId,
  useAcpVisibleBound,
  useAcpVisibleDraft,
} from '../../utils/acpStreamStore';
import type { AcpSessionState } from '../../../../../../../../shared/types/codeCliAcp';
import { useCodeCliAcpAuthenticate, useCodeCliAcpConfigSet, useCodeCliAcpRestart, useCodeCliAcpWake } from '../../apis/codeCliAcp';
import { deriveSelectOption } from '../../utils/acpConfigOptions';
import { resolveWarmupPillState, type WarmupStatus } from '../../utils/acpWarmup';
import { classifyConfigSetError } from '../../utils/acpConfigError';
import { matchesModelQuery } from '../../utils/acpSelectorLabel';
import { classifyAuthMethod } from '../../utils/acpAuthMethod';
import { getYunaPopupContainer } from '../../utils/yunaPopupContainer';
import { useI18n } from '../../i18n';
import {
  BadgeWrap,
  ConfigLabel,
  ConfigRow,
  Dot,
  ErrorText,
  PendingHint,
  SelectWrap,
  StateText,
  WakeButton,
  YoloItem,
} from './agentChatAcpBadge.styles';

// info 徽标展示态（suspending/idle 归并 connecting 视觉）
type BadgeView = 'connecting' | 'active' | 'dormant' | 'recovering' | 'error';

/** 会话状态 → 徽标展示态映射（suspending 为挂起执行中的过渡态，视觉归并 connecting） */
function toBadgeView(state: AcpSessionState | null): BadgeView {
  if (state === null || state === 'idle' || state === 'connecting' || state === 'suspending') {
    return 'connecting';
  }
  if (state === 'dormant') {
    return 'dormant';
  }
  if (state === 'recovering') {
    return 'recovering';
  }
  if (state === 'error') {
    return 'error';
  }
  return 'active';
}

/** 徽标展示态 → 状态点语义色 */
function toTone(view: BadgeView): 'primary' | 'primaryAlpha' | 'muted' | 'warn' | 'error' {
  if (view === 'active') {
    return 'primary';
  }
  if (view === 'connecting') {
    return 'primaryAlpha';
  }
  if (view === 'error') {
    return 'error';
  }
  if (view === 'recovering') {
    return 'warn';
  }
  return 'muted';
}

/** 徽标展示态 → 文案 key */
function stateTextKey(view: BadgeView): string {
  return `agent.acp.badge.${view}`;
}

// info 三态确认超时（ms；config_sync 未回推时收敛为已受理，接受下回合生效）
const CONFIG_PENDING_TIMEOUT_MS = 5_000;

/** ACP 会话头徽标：无绑定会话返回 null */
export function AgentChatAcpBadge() {
  const { t } = useI18n();
  const { message } = App.useApp();
  // info 配置下发错误文案（按分类：确认超时/更新中 → 专用文案，其余回退通用/原始消息）
  const configSetErrorText = (res: unknown): string => {
    const err = (res as { data?: { data?: { error?: { message?: string } } } } | undefined)?.data?.data?.error;
    const kind = classifyConfigSetError(err ?? undefined).kind;
    if (kind === 'confirmation_timeout') {
      return t('agent.acp.configTimeout');
    }
    if (kind === 'config_update_in_progress') {
      return t('agent.acp.configBusy');
    }
    return err?.message || t('agent.acp.configSetFailed');
  };
  // info 鉴权按钮提示：按鉴权方式分类（终端登录 / 环境变量登录）
  const authMethodTitle = (method: { id: string; [key: string]: unknown }): string | undefined => {
    const kind = classifyAuthMethod(
      method as { type?: string; vars?: unknown[]; _meta?: Record<string, unknown> },
    );
    if (kind === 'terminal') {
      return t('agent.acp.authTerminal');
    }
    if (kind === 'env_var') {
      return t('agent.acp.authEnvVar');
    }
    return undefined;
  };
  const bound = useAcpVisibleBound();
  const draft = useAcpVisibleDraft();
  const sessionInit = bound?.sessionInit;
  // info T29 动态配置项（config_options_sync 推送优先，回落 sessionInit 初始上报）
  // info 使用统一派生（category 优先，回退 id 别名；兼容 camel/snake 形状）
  const modelOpt = deriveSelectOption(draft?.config.options, 'model', ['model']);
  const modeOpt = deriveSelectOption(draft?.config.options, 'mode', ['mode']);
  // info T24 thought-level 配置项（id/category 兼容 reasoning_effort）
  const thoughtOpt = deriveSelectOption(draft?.config.options, 'thought_level', ['thought_level', 'reasoning_effort']);
  // info observed 真值（config_sync / config_options_sync 回推优先，回落 sessionInit 初始值）
  const observedModel = draft?.config.model ?? modelOpt?.currentValue ?? sessionInit?.currentModelId;
  const observedMode = draft?.config.mode ?? modeOpt?.currentValue ?? sessionInit?.currentModeId;
  // info thought-level observed 真值（config_options_sync 回推）
  const observedThought = thoughtOpt?.currentValue;
  // info 唤醒请求 loading（AGENTS 强制 loading：请求期间交互元素禁用）
  const [, fetchWake] = useCodeCliAcpWake();
  const [, fetchRestart] = useCodeCliAcpRestart();
  const [, fetchAuthenticate] = useCodeCliAcpAuthenticate();
  const [wakeLoading, setWakeLoading] = useState(false);
  // info T30 运行时重启 loading
  const [restartLoading, setRestartLoading] = useState(false);
  // info T29 鉴权触发 loading（按 methodId）
  const [authLoading, setAuthLoading] = useState<string | null>(null);
  // info 三态确认 pending（乐观目标值；config_sync 到达或超时收敛）
  const [pendingModel, setPendingModel] = useState<string | null>(null);
  const [pendingMode, setPendingMode] = useState<string | null>(null);
  // info 配置下发 loading（按字段独立，防并发互扰）
  const [modelLoading, setModelLoading] = useState(false);
  const [modeLoading, setModeLoading] = useState(false);
  // info thought-level 三态确认 + 下发 loading（T24）
  const [pendingThought, setPendingThought] = useState<string | null>(null);
  const [thoughtLoading, setThoughtLoading] = useState(false);
  const [, fetchConfigSet] = useCodeCliAcpConfigSet();
  // info YOLO 开关下发 loading（T26：请求期间禁用防重复切换）
  const [yoloLoading, setYoloLoading] = useState(false);

  // info 三态收敛：config_sync 到达（observed 等于目标）即清除 pending
  useEffect(() => {
    if (pendingModel !== null && observedModel === pendingModel) {
      setPendingModel(null);
    }
  }, [observedModel, pendingModel]);
  useEffect(() => {
    if (pendingMode !== null && observedMode === pendingMode) {
      setPendingMode(null);
    }
  }, [observedMode, pendingMode]);
  useEffect(() => {
    if (pendingThought !== null && observedThought === pendingThought) {
      setPendingThought(null);
    }
  }, [observedThought, pendingThought]);

  // info pending 超时收敛（5s 未确认接受下回合生效，避免永久 pending）
  const pendingTimerRef = useRef<number | null>(null);
  const armPendingTimeout = (): void => {
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
    }
    pendingTimerRef.current = window.setTimeout(() => {
      pendingTimerRef.current = null;
      setPendingModel(null);
      setPendingMode(null);
      setPendingThought(null);
    }, CONFIG_PENDING_TIMEOUT_MS);
  };
  useEffect(
    () => () => {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
      }
    },
    []
  );

  /** 唤醒 dormant 会话（请求期间强制 loading；错误信封显式提示） */
  const handleWake = (): void => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId) {
      return;
    }
    setWakeLoading(true);
    fetchWake({ data: { threadId } })
      .then((res) => {
        // info 唤醒成功后徽标随 state_change(active) 事件自动收敛；此处仅处理错误信封
        if (res.data?.data?.error) {
          message.error(res.data.data.error.message || t('agent.acp.wakeFailed'));
        }
      })
      .catch(() => {
        message.error(t('agent.acp.wakeFailed'));
      })
      .finally(() => setWakeLoading(false));
  };

  /** 鉴权触发（T29：按 auth_methods 的 id 调用 session/authenticate） */
  const handleAuth = (methodId: string): void => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId || authLoading) {
      return;
    }
    setAuthLoading(methodId);
    fetchAuthenticate({ data: { threadId, methodId } })
      .then((res) => {
        if (res.data?.data?.error) {
          message.error(res.data.data.error.message || t('agent.acp.authFailed'));
        }
      })
      .catch(() => {
        message.error(t('agent.acp.authFailed'));
      })
      .finally(() => setAuthLoading(null));
  };

  /** 运行时重启（T30：杀连接后按唤醒链路重建；请求期间强制 loading） */
  const handleRestart = (): void => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId) {
      return;
    }
    setRestartLoading(true);
    fetchRestart({ data: { threadId } })
      .then((res) => {
        if (res.data?.data?.error) {
          message.error(res.data.data.error.message || t('agent.acp.restartFailed'));
        }
      })
      .catch(() => {
        message.error(t('agent.acp.restartFailed'));
      })
      .finally(() => setRestartLoading(false));
  };

  /** 模型切换三态下发 */
  const handleSelectModel = (modelId: string): void => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId || modelId === (pendingModel ?? observedModel)) {
      return;
    }
    setPendingModel(modelId);
    setModelLoading(true);
    armPendingTimeout();
    fetchConfigSet({ data: { threadId, model: modelId } })
      .then((res) => {
        if (res.data?.data?.error) {
          setPendingModel(null);
          message.error(configSetErrorText(res));
        }
      })
      .catch(() => {
        setPendingModel(null);
        message.error(t('agent.acp.configSetFailed'));
      })
      .finally(() => setModelLoading(false));
  };

  /** 模式切换三态下发 */
  const handleSelectMode = (modeId: string): void => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId || modeId === (pendingMode ?? observedMode)) {
      return;
    }
    setPendingMode(modeId);
    setModeLoading(true);
    armPendingTimeout();
    fetchConfigSet({ data: { threadId, mode: modeId } })
      .then((res) => {
        if (res.data?.data?.error) {
          setPendingMode(null);
          message.error(configSetErrorText(res));
        }
      })
      .catch(() => {
        setPendingMode(null);
        message.error(t('agent.acp.configSetFailed'));
      })
      .finally(() => setModeLoading(false));
  };

  /** thought-level 切换三态下发（T24：通用 configId/value 下发） */
  const handleSelectThought = (value: string): void => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId || !thoughtOpt || value === (pendingThought ?? observedThought)) {
      return;
    }
    setPendingThought(value);
    setThoughtLoading(true);
    armPendingTimeout();
    fetchConfigSet({ data: { threadId, configId: thoughtOpt.id, value } })
      .then((res) => {
        if (res.data?.data?.error) {
          setPendingThought(null);
          message.error(configSetErrorText(res));
        }
      })
      .catch(() => {
        setPendingThought(null);
        message.error(t('agent.acp.configSetFailed'));
      })
      .finally(() => setThoughtLoading(false));
  };

  /** YOLO 开关切换（T26：开启走 Popconfirm 风险确认后下发；关闭直接下发） */
  const handleYoloChange = (next: boolean): void => {
    const threadId = getAcpVisibleThreadId();
    if (!threadId || yoloLoading) {
      return;
    }
    setYoloLoading(true);
    fetchConfigSet({ data: { threadId, yoloAutoAnswer: next } })
      .then((res) => {
        if (res.data?.data?.error) {
          message.error(configSetErrorText(res));
        }
      })
      .catch(() => {
        message.error(t('agent.acp.configSetFailed'));
      })
      .finally(() => setYoloLoading(false));
  };

  // info 无绑定会话整块不渲染（hooks 全部先于 early return，满足规则）
  if (!bound) {
    return null;
  }
  const view = toBadgeView(draft?.sessionState ?? null);
  // info 唤醒 pill 态（由展示态映射预热状态；dormant 可点击唤醒，触发中转圈）
  const warmupStatus: WarmupStatus =
    view === 'dormant' ? 'dormant' : view === 'error' ? 'failed' : view === 'active' ? 'ready' : 'pending';
  const wakePill = resolveWarmupPillState({ status: warmupStatus, triggering: wakeLoading, canTrigger: true });
  // info 展示值（pending 优先，未确认前展示目标值）
  const shownModel = pendingModel ?? observedModel;
  const shownMode = pendingMode ?? observedMode;
  const shownThought = pendingThought ?? observedThought;
  // info 候选列表（T29 动态 configOptions 优先；CLI 未上报时不渲染选择器，不发明 preset 数据）
  const modelOptions = modelOpt
    ? modelOpt.options.map((m) => ({ value: m.value, label: m.label }))
    : (sessionInit?.models ?? []).map((m) => ({ value: m.modelId, label: m.name }));
  const modeOptions = modeOpt
    ? modeOpt.options.map((m) => ({ value: m.value, label: m.label }))
    : (sessionInit?.modes ?? [])
        .filter((m) => m.available)
        .map((m) => ({ value: m.id, label: m.name }));
  const thoughtOptions = thoughtOpt ? thoughtOpt.options.map((m) => ({ value: m.value, label: m.label })) : [];
  const showPending = pendingModel !== null || pendingMode !== null || pendingThought !== null;
  // info YOLO 门控与展示态（T26：preset 支持才渲染开关；展示值 config_sync 回推优先，回落绑定快照/STATE 对账）
  const yoloSupported = bound.supportsYolo === true;
  const yoloOn = draft?.config.yoloAutoAnswer ?? bound.yoloAutoAnswer ?? false;
  // info T29 鉴权方法（握手上报；error 态渲染触发按钮）
  const authMethods = sessionInit?.authMethods ?? [];

  return (
    <BadgeWrap>
      <Dot $tone={toTone(view)} aria-hidden />
      <StateText>{t(stateTextKey(view))}</StateText>
      {view === 'dormant' ? (
        <WakeButton type="button" $loading={wakePill.loading} disabled={!wakePill.clickable} onClick={handleWake}>
          {t('agent.acp.wake')}
        </WakeButton>
      ) : null}
      {view !== 'dormant' ? (
        <WakeButton type="button" $loading={restartLoading} disabled={restartLoading} onClick={handleRestart}>
          {t('agent.acp.restart')}
        </WakeButton>
      ) : null}
      {view === 'error' && draft?.stateMessage ? <ErrorText>{draft.stateMessage}</ErrorText> : null}
      {view === 'error' && authMethods.length > 0 ? (
        <ConfigRow>
          {authMethods.map((method) => (
            <WakeButton
              key={method.id}
              type="button"
              title={authMethodTitle(method)}
              $loading={authLoading === method.id}
              disabled={authLoading !== null}
              onClick={() => handleAuth(method.id)}
            >
              {method.name ?? method.description ?? method.id}
            </WakeButton>
          ))}
        </ConfigRow>
      ) : null}
      {yoloSupported ? (
        <YoloItem>
          <ConfigLabel>{t('agent.acp.yoloLabel')}</ConfigLabel>
          {yoloOn ? (
            <Switch
              size="small"
              checked
              loading={yoloLoading}
              disabled={yoloLoading}
              onChange={(next) => handleYoloChange(next)}
            />
          ) : (
            <Popconfirm
              title={t('agent.acp.yoloConfirmTitle')}
              description={t('agent.acp.yoloConfirmDesc')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              getPopupContainer={getYunaPopupContainer}
              onConfirm={() => handleYoloChange(true)}
            >
              <Switch size="small" checked={false} loading={yoloLoading} disabled={yoloLoading} />
            </Popconfirm>
          )}
        </YoloItem>
      ) : null}
      {modelOptions.length > 0 || modeOptions.length > 0 || thoughtOptions.length > 0 ? (
        <ConfigRow>
          {modelOptions.length > 0 ? (
            <>
              <ConfigLabel>{t('agent.acp.modelLabel')}</ConfigLabel>
              <SelectWrap $loading={modelLoading}>
                <Select
                  size="small"
                  variant="borderless"
                  popupMatchSelectWidth={false}
                  getPopupContainer={getYunaPopupContainer}
                  showSearch
                  filterOption={(input, option) =>
                    matchesModelQuery(
                      { id: String(option?.value ?? ''), label: String(option?.label ?? '') },
                      input.toLowerCase(),
                    )
                  }
                  options={modelOptions}
                  value={shownModel}
                  onChange={handleSelectModel}
                  loading={modelLoading}
                  disabled={view !== 'active'}
                />
              </SelectWrap>
            </>
          ) : null}
          {modeOptions.length > 0 ? (
            <>
              <ConfigLabel>{t('agent.acp.modeLabel')}</ConfigLabel>
              <SelectWrap $loading={modeLoading}>
                <Select
                  size="small"
                  variant="borderless"
                  popupMatchSelectWidth={false}
                  getPopupContainer={getYunaPopupContainer}
                  options={modeOptions}
                  value={shownMode}
                  onChange={handleSelectMode}
                  loading={modeLoading}
                  disabled={view !== 'active'}
                />
              </SelectWrap>
            </>
          ) : null}
          {thoughtOptions.length > 0 ? (
            <>
              <ConfigLabel>{t('agent.acp.thoughtLevelLabel')}</ConfigLabel>
              <SelectWrap $loading={thoughtLoading}>
                <Select
                  size="small"
                  variant="borderless"
                  popupMatchSelectWidth={false}
                  getPopupContainer={getYunaPopupContainer}
                  options={thoughtOptions}
                  value={shownThought}
                  onChange={handleSelectThought}
                  loading={thoughtLoading}
                  disabled={view !== 'active'}
                />
              </SelectWrap>
            </>
          ) : null}
          {showPending ? <PendingHint>{t('agent.acp.configPending')}</PendingHint> : null}
        </ConfigRow>
      ) : null}
    </BadgeWrap>
  );
}
