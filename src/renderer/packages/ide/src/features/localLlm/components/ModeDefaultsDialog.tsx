/**
 * 按模式设置窗口：为每个模型编辑 re / adventure / writing / coding 的加载设置、采样与附加提示词。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal, Select, Switch } from 'antd';
import styled from 'styled-components';
import {
  LOCAL_LLM_APP_MODES,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmAllModeDefaults,
  type LocalLlmAppMode,
  type LocalLlmModeDefaults,
  type LocalLlmModeSampling,
  type LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import {
  builtInModeSampling,
  LOCAL_LLM_MODE_LABELS,
  modeDefaultsEmpty,
} from '../../../../../../../shared/localLlm/modes';
import { localLlmApi } from '../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../yuna/utils/yunaPopupContainer';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import {
  buildLoadPreset,
  createLoadPresetForm,
  loadPresetToForm,
  type LoadPresetFormState,
} from '../utils/loadPreset';
import { readSavedLoadForm } from '../utils/localLlmPreferences';
import { LoadPresetFields } from './LoadPresetFields';
import { ModeSamplingFields } from './ModeSamplingFields';

// 表单行
const FieldRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 开关行
const SwitchRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 12px 0 8px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
`;

// 区块分隔线
const SectionDivider = styled.hr`
  margin: 14px 0 8px;
  border: none;
  border-top: 1px solid ${theme.borderSoft};
`;

// 提示文字
const Hint = styled.div`
  margin: 4px 0 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.5;
`;

// 状态文字
const StatusText = styled.div`
  margin-top: 10px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
`;

// 操作按钮行
const ActionRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 模式设置窗口属性
interface ModeDefaultsDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 当前快照
  snapshot: LocalLlmSnapshot;
}

// 按模式设置窗口
export function ModeDefaultsDialog(props: ModeDefaultsDialogProps): ReactElement {
  // 全部模型的模式覆盖配置
  const [all, setAll] = useState<LocalLlmAllModeDefaults>({});
  // 当前选中的模型 ID
  const [modelId, setModelId] = useState('');
  // 当前选中的模式
  const [mode, setMode] = useState<LocalLlmAppMode>('coding');
  // 是否自定义加载设置
  const [ownLoad, setOwnLoad] = useState(false);
  // 加载设置表单
  const [form, setForm] = useState<LoadPresetFormState | null>(null);
  // 是否自定义采样
  const [ownSampling, setOwnSampling] = useState(false);
  // 采样值
  const [sampling, setSampling] = useState<LocalLlmModeSampling>({});
  // 附加系统提示词
  const [prompt, setPrompt] = useState('');
  // 是否展开高级加载参数
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // 初始读取中
  const [loading, setLoading] = useState(false);
  // 保存中
  const [saving, setSaving] = useState(false);
  // 失败
  const [failed, setFailed] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);

  // 模型选项
  const modelOptions = useMemo(
    () => props.snapshot.models.map((model) => ({ value: model.id, label: model.displayName })),
    [props.snapshot.models],
  );
  // 当前模型
  const model = useMemo(
    () => props.snapshot.models.find((item) => item.id === modelId) ?? null,
    [modelId, props.snapshot.models],
  );
  // 当前模型 ID（确保有效）
  const activeModelId =
    modelId && modelOptions.some((option) => option.value === modelId)
      ? modelId
      : (modelOptions[0]?.value ?? '');

  // 打开时读取全部模式配置
  useEffect(() => {
    if (!props.open) {
      return;
    }
    setFailed(false);
    setMessage(null);
    setLoading(true);
    void localLlmApi
      .getModeDefaults()
      .then((result) => {
        setAll(result);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, [props.open]);

  // 模型或模式变化时把已保存的覆盖设置载入编辑状态
  useEffect(() => {
    if (!props.open || !model) {
      return;
    }
    const saved = all[activeModelId]?.[mode];
    const baseForm = {
      ...createLoadPresetForm(model),
      ...(readSavedLoadForm(model.id) ?? {}),
    };
    setOwnLoad(Boolean(saved?.load));
    setForm(saved?.load ? loadPresetToForm(saved.load, model) : baseForm);
    setOwnSampling(Boolean(saved?.sampling));
    setSampling(saved?.sampling ?? builtInModeSampling(mode));
    setPrompt(saved?.systemPrompt ?? '');
    setAdvancedOpen(false);
  }, [activeModelId, all, mode, model, props.open]);

  // 保存当前模型当前模式的覆盖设置
  const handleSave = useCallback(async () => {
    if (!model || saving) {
      return;
    }
    setSaving(true);
    setFailed(false);
    setMessage(null);
    try {
      const load =
        ownLoad && form ? buildLoadPreset(form, props.snapshot.capabilities) : null;
      const next: LocalLlmModeDefaults = {
        load,
        sampling: ownSampling ? sampling : null,
        systemPrompt: prompt,
      };
      const value = modeDefaultsEmpty(next) ? null : next;
      await localLlmApi.setModeDefaults(model.id, mode, value);
      setAll((previous) => {
        const copy: LocalLlmAllModeDefaults = JSON.parse(JSON.stringify(previous));
        const modes = { ...(copy[model.id] ?? {}) };
        if (value === null) {
          delete modes[mode];
        } else {
          modes[mode] = value;
        }
        if (Object.keys(modes).length > 0) {
          copy[model.id] = modes;
        } else {
          delete copy[model.id];
        }
        return copy;
      });
      setMessage(
        value === null
          ? `已清除 ${model.displayName} 的 ${LOCAL_LLM_MODE_LABELS[mode]} 模式设置`
          : `已保存 ${model.displayName} 的 ${LOCAL_LLM_MODE_LABELS[mode]} 模式设置`,
      );
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }, [form, mode, model, ownLoad, ownSampling, prompt, props.snapshot.capabilities, sampling, saving]);

  // 清除当前模型当前模式的覆盖设置
  const handleClear = useCallback(async () => {
    if (!model || saving) {
      return;
    }
    setSaving(true);
    setFailed(false);
    try {
      await localLlmApi.setModeDefaults(model.id, mode, null);
      setAll((previous) => {
        const copy: LocalLlmAllModeDefaults = JSON.parse(JSON.stringify(previous));
        const modes = { ...(copy[model.id] ?? {}) };
        delete modes[mode];
        if (Object.keys(modes).length > 0) {
          copy[model.id] = modes;
        } else {
          delete copy[model.id];
        }
        return copy;
      });
      setMessage(`已清除 ${model.displayName} 的 ${LOCAL_LLM_MODE_LABELS[mode]} 模式设置`);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }, [mode, model, saving]);

  // 内置采样摘要
  const builtIn = useMemo(() => builtInModeSampling(mode), [mode]);

  return (
    <Modal
      open={props.open}
      title="按模式设置"
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {loading ? (
        <Hint>正在读取按模式设置…</Hint>
      ) : (
        <>
          <FieldRow>
            <span>模型</span>
            <Select
              value={activeModelId || undefined}
              options={modelOptions}
              disabled={saving}
              onChange={setModelId}
            />
          </FieldRow>
          <FieldRow>
            <span>模式（仅非 Chat 模式）</span>
            <Select
              value={mode}
              options={LOCAL_LLM_APP_MODES.map((item) => ({
                value: item,
                label: LOCAL_LLM_MODE_LABELS[item],
              }))}
              disabled={saving}
              onChange={(value: LocalLlmAppMode) => setMode(value)}
            />
          </FieldRow>
          <SwitchRow>
            <span>自定义加载设置（不开启时沿用该模型默认加载设置）</span>
            <Switch
              checked={ownLoad}
              disabled={saving || !form}
              onChange={(checked) => {
                if (checked && !form && model) {
                  setForm({
                    ...createLoadPresetForm(model),
                    ...(readSavedLoadForm(model.id) ?? {}),
                  });
                }
                setOwnLoad(checked);
              }}
            />
          </SwitchRow>
          {ownLoad && form ? (
            <>
              <LoadPresetFields
                form={form}
                capabilities={props.snapshot.capabilities}
                loraFiles={model?.resources.loraFiles ?? []}
                hasMmproj={Boolean(model?.resources.mmprojFile)}
                hasDraft={Boolean(model?.resources.draftFile)}
                advancedOpen={advancedOpen}
                onChange={(patch) => setForm((current) => (current ? { ...current, ...patch } : current))}
              />
              <Button
                type="link"
                size="small"
                onClick={() => setAdvancedOpen((open) => !open)}
              >
                {advancedOpen ? '收起高级参数' : '展开高级参数'}
              </Button>
            </>
          ) : null}
          <SectionDivider />
          <SwitchRow>
            <span>自定义采样（不开启时使用该模式内置采样）</span>
            <Switch
              checked={ownSampling}
              disabled={saving}
              onChange={(checked) => {
                if (checked) {
                  setSampling((current) =>
                    Object.keys(current).length > 0 ? current : builtInModeSampling(mode),
                  );
                }
                setOwnSampling(checked);
              }}
            />
          </SwitchRow>
          {ownSampling ? (
            <ModeSamplingFields
              value={sampling}
              disabled={saving}
              onChange={(patch) => setSampling((current) => ({ ...current, ...patch }))}
            />
          ) : (
            <Hint>
              内置采样：{Object.entries(builtIn).map(([key, value]) => `${key} ${value}`).join(' · ')}
            </Hint>
          )}
          <SectionDivider />
          <FieldRow>
            <span>附加系统提示词（追加在内置提示词之后）</span>
            <Input.TextArea
              rows={3}
              value={prompt}
              disabled={saving}
              placeholder="留空表示不追加"
              onChange={(event) => setPrompt(event.target.value)}
            />
          </FieldRow>
          <ActionRow>
            <Button
              type="primary"
              loading={saving}
              disabled={saving || !model}
              onClick={() => {
                void handleSave();
              }}
            >
              保存设置
            </Button>
            <Button
              loading={saving}
              disabled={saving || !model}
              onClick={() => {
                void handleClear();
              }}
            >
              清除该模式设置
            </Button>
          </ActionRow>
          {failed ? <StatusText>{LOCAL_LLM_UNAVAILABLE_MESSAGE}</StatusText> : null}
          {message ? <StatusText>{message}</StatusText> : null}
        </>
      )}
    </Modal>
  );
}
