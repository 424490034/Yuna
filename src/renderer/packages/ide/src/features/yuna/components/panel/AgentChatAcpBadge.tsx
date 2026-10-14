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
import { useCodeCliAcpConfigSet, useCodeCliAcpWake } from '../../apis/codeCliAcp';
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
  const bound = useAcpVisibleBound();
  const draft = useAcpVisibleDraft();
  const sessionInit = bound?.sessionInit;
  // info T29 动态配置项（config_options_sync 推送优先，回落 sessionInit 初始上报）
  const modelOpt = draft?.config.options?.find((o) => o.id === 'model' || o.category === 'model');
  const modeOpt = draft?.config.options?.find((o) => o.id === 'mode' || o.category === 'mode');
  // info observed 真值（config_sync / config_options_sync 回推优先，回落 sessionInit 初始值）
  const observedModel = draft?.config.model ?? modelOpt?.currentValue ?? sessionInit?.currentModelId;
  const observedMode = draft?.config.mode ?? modeOpt?.currentValue ?? sessionInit?.currentModeId;
  // info 唤醒请求 loading（AGENTS 强制 loading：请求期间交互元素禁用）
  const [, fetchWake] = useCodeCliAcpWake();
  const [wakeLoading, setWakeLoading] = useState(false);
  // info 三态确认 pending（乐观目标值；config_sync 到达或超时收敛）
  const [pendingModel, setPendingModel] = useState<string | null>(null);
  const [pendingMode, setPendingMode] = useState<string | null>(null);
  // info 配置下发 loading（按字段独立，防并发互扰）
  const [modelLoading, setModelLoading] = useState(false);
  const [modeLoading, setModeLoading] = useState(false);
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
          message.error(res.data.data.error.message || t('agent.acp.configSetFailed'));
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
          message.error(res.data.data.error.message || t('agent.acp.configSetFailed'));
        }
      })
      .catch(() => {
        setPendingMode(null);
        message.error(t('agent.acp.configSetFailed'));
      })
      .finally(() => setModeLoading(false));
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
          message.error(res.data.data.error.message || t('agent.acp.configSetFailed'));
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
  // info 展示值（pending 优先，未确认前展示目标值）
  const shownModel = pendingModel ?? observedModel;
  const shownMode = pendingMode ?? observedMode;
  // info 候选列表（T29 动态 configOptions 优先；CLI 未上报时不渲染选择器，不发明 preset 数据）
  const modelOptions = modelOpt
    ? (modelOpt.options ?? []).map((m) => ({ value: m.value, label: m.name }))
    : (sessionInit?.models ?? []).map((m) => ({ value: m.modelId, label: m.name }));
  const modeOptions = modeOpt
    ? (modeOpt.options ?? []).map((m) => ({ value: m.value, label: m.name }))
    : (sessionInit?.modes ?? [])
        .filter((m) => m.available)
        .map((m) => ({ value: m.id, label: m.name }));
  const showPending = pendingModel !== null || pendingMode !== null;
  // info YOLO 门控与展示态（T26：preset 支持才渲染开关；展示值 config_sync 回推优先，回落绑定快照/STATE 对账）
  const yoloSupported = bound.supportsYolo === true;
  const yoloOn = draft?.config.yoloAutoAnswer ?? bound.yoloAutoAnswer ?? false;

  return (
    <BadgeWrap>
      <Dot $tone={toTone(view)} aria-hidden />
      <StateText>{t(stateTextKey(view))}</StateText>
      {view === 'dormant' ? (
        <WakeButton type="button" $loading={wakeLoading} disabled={wakeLoading} onClick={handleWake}>
          {t('agent.acp.wake')}
        </WakeButton>
      ) : null}
      {view === 'error' && draft?.stateMessage ? <ErrorText>{draft.stateMessage}</ErrorText> : null}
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
              onConfirm={() => handleYoloChange(true)}
            >
              <Switch size="small" checked={false} loading={yoloLoading} disabled={yoloLoading} />
            </Popconfirm>
          )}
        </YoloItem>
      ) : null}
      {modelOptions.length > 0 || modeOptions.length > 0 ? (
        <ConfigRow>
          {modelOptions.length > 0 ? (
            <>
              <ConfigLabel>{t('agent.acp.modelLabel')}</ConfigLabel>
              <SelectWrap $loading={modelLoading}>
                <Select
                  size="small"
                  variant="borderless"
                  popupMatchSelectWidth={false}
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
                  options={modeOptions}
                  value={shownMode}
                  onChange={handleSelectMode}
                  loading={modeLoading}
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
