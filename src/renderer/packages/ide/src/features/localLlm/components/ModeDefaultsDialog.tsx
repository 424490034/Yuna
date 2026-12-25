/**
 * 按模式设置窗口：为每个模型编辑 re / adventure / writing / coding 的加载设置、采样与附加提示词。
 */
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal, Select } from 'antd';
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
import { getYunaRootPopupContainer } from '../../../../../agent-chat/src/utils/yunaPopupContainer';
import {
  buildLoadPreset,
  createLoadPresetForm,
  loadPresetToForm,
  type LoadPresetFormState,
} from '../utils/loadPreset';
import { readSavedLoadForm } from '../utils/localLlmPreferences';
import { ModeLoadSection } from './ModeLoadSection';
import { ModeSamplingSection } from './ModeSamplingSection';
import { FieldRow, SectionDivider, Hint, StatusText, ActionRow } from './modeDefaultsDialogStyled';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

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
  // 界面翻译
  const t = useLocalLlmT();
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

  // 表单已初始化的模型与模式组合键（防止快照引用变化覆盖未保存编辑）
  const initFormKeyRef = useRef('');
  // 打开时读取全部模式配置
  useEffect(() => {
    if (!props.open) {
      initFormKeyRef.current = '';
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
    const formKey = `${activeModelId}::${mode}`;
    if (initFormKeyRef.current === formKey) {
      return;
    }
    initFormKeyRef.current = formKey;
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
          ? t('llm.已清除 {{p0}} 的 {{p1}} 模式设置', {
              p0: model.displayName,
              p1: LOCAL_LLM_MODE_LABELS[mode],
            })
          : t('llm.已保存 {{p0}} 的 {{p1}} 模式设置', {
              p0: model.displayName,
              p1: LOCAL_LLM_MODE_LABELS[mode],
            }),
      );
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }, [form, mode, model, ownLoad, ownSampling, prompt, props.snapshot.capabilities, sampling, saving, t]);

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
      setMessage(
        t('llm.已清除 {{p0}} 的 {{p1}} 模式设置', {
          p0: model.displayName,
          p1: LOCAL_LLM_MODE_LABELS[mode],
        }),
      );
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }, [mode, model, saving, t]);

  // 内置采样摘要
  const builtIn = useMemo(() => builtInModeSampling(mode), [mode]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.按模式设置')}
      footer={null}
      width={760}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {loading ? (
        <Hint>{t('llm.正在读取按模式设置…')}</Hint>
      ) : (
        <>
          <FieldRow>
            <span>{t('llm.模型')}</span>
            <Select
              value={activeModelId || undefined}
              options={modelOptions}
              disabled={saving}
              onChange={setModelId}
            />
          </FieldRow>
          <FieldRow>
            <span>{t('llm.模式（仅非 Chat 模式）')}</span>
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
          <ModeLoadSection
            ownLoad={ownLoad}
            form={form}
            model={model}
            snapshot={props.snapshot}
            advancedOpen={advancedOpen}
            disabled={saving}
            onToggle={(checked) => {
              if (checked && !form && model) {
                setForm({
                  ...createLoadPresetForm(model),
                  ...(readSavedLoadForm(model.id) ?? {}),
                });
              }
              setOwnLoad(checked);
            }}
            onChange={(patch) => setForm((current) => (current ? { ...current, ...patch } : current))}
            onToggleAdvanced={() => setAdvancedOpen((open) => !open)}
          />
          <ModeSamplingSection
            ownSampling={ownSampling}
            sampling={sampling}
            builtIn={builtIn}
            disabled={saving}
            onToggle={(checked) => {
              if (checked) {
                setSampling((current) =>
                  Object.keys(current).length > 0 ? current : builtInModeSampling(mode),
                );
              }
              setOwnSampling(checked);
            }}
            onChange={(patch) => setSampling((current) => ({ ...current, ...patch }))}
          />
          <SectionDivider />
          <FieldRow>
            <span>{t('llm.附加系统提示词（追加在内置提示词之后）')}</span>
            <Input.TextArea
              rows={3}
              value={prompt}
              disabled={saving}
              placeholder={t('llm.留空表示不追加')}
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
              {t('llm.保存设置')}
            </Button>
            <Button
              loading={saving}
              disabled={saving || !model}
              onClick={() => {
                void handleClear();
              }}
            >
              {t('llm.清除该模式设置')}
            </Button>
          </ActionRow>
          {failed ? <StatusText>{t('llm.' + LOCAL_LLM_UNAVAILABLE_MESSAGE)}</StatusText> : null}
          {message ? <StatusText>{message}</StatusText> : null}
        </>
      )}
    </Modal>
  );
}
