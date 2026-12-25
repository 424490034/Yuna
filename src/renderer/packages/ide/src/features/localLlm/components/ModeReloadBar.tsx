/**
 * 模式重新加载提示条：当前模型加载预设与所选模式的加载覆盖不一致时，提供重新加载。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import styled from 'styled-components';
import type {
  LocalLlmAllModeDefaults,
  LocalLlmAppMode,
  LocalLlmLoadPreset,
} from '../../../../../../../shared/localLlm/contracts';
import { LOCAL_LLM_MODE_LABELS, sameLoadPreset } from '../../../../../../../shared/localLlm/modes';
import { localLlmApi } from '../apis/localLlmApi';
import { useLocalLlmControllerContext } from '../context/LocalLlmControllerContext';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 提示条
const Bar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 16px;
  border-bottom: 1px solid ${theme.borderSoft};
  background: ${theme.warningSoft};
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
`;

// 提示文字
const Text = styled.span`
  flex: 1;
  min-width: 0;
`;

// 模式重新加载提示条属性
interface ModeReloadBarProps {
  // 模式
  mode: LocalLlmAppMode;
  // 模型 ID；null 表示当前已加载的模型
  modelId: string | null;
}

// 模式重新加载提示条
export function ModeReloadBar(props: ModeReloadBarProps): ReactElement | null {
  const t = useLocalLlmT();
  const controller = useLocalLlmControllerContext();
  const snapshot = controller.snapshot;
  // 按模式覆盖设置
  const [defaults, setDefaults] = useState<LocalLlmAllModeDefaults | null>(null);
  // 最近一次加载使用的预设
  const [loadedPreset, setLoadedPreset] = useState<LocalLlmLoadPreset | null>(null);
  // 重新加载中
  const [busy, setBusy] = useState(false);

  // 读取按模式设置
  useEffect(() => {
    let alive = true;
    void localLlmApi
      .getModeDefaults()
      .then((value) => {
        if (alive) setDefaults(value);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // 当前模型实例
  const instance = useMemo(() => {
    if (!snapshot) return null;
    const instances = snapshot.instances.filter(
      (item) => item.state === 'ready' || item.state === 'busy' || item.state === 'idle',
    );
    return props.modelId
      ? (instances.find((item) => item.modelId === props.modelId) ?? null)
      : (instances[0] ?? null);
  }, [props.modelId, snapshot]);
  // 实际模型 ID
  const effectiveModelId = instance?.modelId ?? props.modelId;
  // 实例签名，变化时重新读取已加载预设
  const instanceSignature = snapshot
    ? snapshot.instances.map((item) => `${item.id}:${item.state}`).join(',')
    : '';

  // 读取模型最近一次加载预设
  useEffect(() => {
    if (!effectiveModelId) {
      setLoadedPreset(null);
      return;
    }
    let alive = true;
    void localLlmApi
      .getLoadedPreset(effectiveModelId)
      .then((value) => {
        if (alive) setLoadedPreset(value);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [effectiveModelId, instanceSignature]);

  // 重新加载
  const reload = useCallback(async () => {
    if (!instance || busy) return;
    const override = effectiveModelId ? defaults?.[effectiveModelId]?.[props.mode]?.load : null;
    if (!override) return;
    setBusy(true);
    try {
      await controller.unloadInstance(instance.id);
      await controller.loadInstance(instance.modelId, override);
    } finally {
      setBusy(false);
    }
  }, [busy, controller, defaults, effectiveModelId, instance, props.mode]);

  if (!instance || !defaults || !effectiveModelId) return null;
  const override = defaults[effectiveModelId]?.[props.mode]?.load ?? null;
  if (!override) return null;
  if (loadedPreset && sameLoadPreset(loadedPreset, override)) return null;

  return (
    <Bar role="status">
      <Text>
        {t('llm.当前模型加载设置与 {{p0}} 模式的加载设置不一致。', {
          p0: LOCAL_LLM_MODE_LABELS[props.mode],
        })}
      </Text>
      <Button
        size="small"
        loading={busy}
        disabled={busy}
        onClick={() => {
          void reload();
        }}
      >
        {t('llm.按模式设置重新加载')}
      </Button>
    </Bar>
  );
}
