/**
 * 自定义 llama.cpp 构建目录窗口。
 */
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal, Select } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../agent-chat/src/utils/yunaPopupContainer';
import { LlamaBuildUpdateSection } from './LlamaBuildUpdateSection';
import { Hint, StatusText, ActionRow, SectionDivider } from './llamaBuildDialogStyled';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 构建目录窗口属性
interface LlamaBuildDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 当前快照
  snapshot: LocalLlmSnapshot;
}

// 自定义 llama.cpp 构建目录窗口
export function LlamaBuildDialog(props: LlamaBuildDialogProps): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 输入中的构建目录
  const [directory, setDirectory] = useState('');
  // 当前已保存目录
  const [current, setCurrent] = useState<string | null>(null);
  // 读取中
  const [loading, setLoading] = useState(false);
  // 保存中
  const [saving, setSaving] = useState(false);
  // 失败
  const [failed, setFailed] = useState(false);
  // 提示
  const [message, setMessage] = useState<string | null>(null);
  // 模型级构建：选中模型
  const [selectedModelId, setSelectedModelId] = useState('');
  // 模型级构建：目录
  const [modelBuildDir, setModelBuildDir] = useState('');
  // 模型级构建保存中
  const [modelSaving, setModelSaving] = useState(false);

  // 模型选项
  const modelOptions = useMemo(
    () => props.snapshot.models.map((model) => ({ value: model.id, label: model.displayName })),
    [props.snapshot.models],
  );
  // 当前模型 ID
  const activeModelId = selectedModelId || modelOptions[0]?.value || '';

  // 模型构建目录已读取的组合键（避免快照更新覆盖正在输入的目录草稿）
  const modelDirKeyRef = useRef('');
  // 打开时读取已保存构建目录
  useEffect(() => {
    if (!props.open) {
      modelDirKeyRef.current = '';
      return;
    }
    setFailed(false);
    setMessage(null);
    setLoading(true);
    void localLlmApi
      .getLlamaBuild()
      .then((result) => {
        setCurrent(result.directory);
        setDirectory(result.directory ?? '');
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, [props.open]);

  // 打开或模型变化时读取模型级构建目录
  useEffect(() => {
    if (!props.open || !activeModelId) {
      return;
    }
    const dirKey = `${activeModelId}`;
    if (modelDirKeyRef.current === dirKey) return;
    if (!modelOptions.some((option) => option.value === activeModelId)) {
      setSelectedModelId(modelOptions[0]?.value ?? '');
      return;
    }
    modelDirKeyRef.current = dirKey;
    let active = true;
    void localLlmApi
      .getModelBuild(activeModelId)
      .then((result) => {
        if (active) {
          setModelBuildDir(result.directory ?? '');
        }
      })
      .catch(() => {
        if (active) {
          setFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [activeModelId, modelOptions, props.open]);

  // 保存当前输入目录
  const handleSet = useCallback(async () => {
    if (saving) {
      return;
    }
    if (!directory.trim()) {
      setMessage(t('llm.请输入 llama.cpp 构建目录'));
      return;
    }
    setSaving(true);
    setFailed(false);
    try {
      const result = await localLlmApi.setLlamaBuild(directory.trim());
      setCurrent(result.directory);
      setMessage(
        result.restartRequired
          ? t('llm.已保存，请在下次启动或重载引擎后生效。')
          : t('llm.已保存并重启当前引擎。'),
      );
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }, [directory, saving, t]);

  // 清除自定义构建目录
  const handleClear = useCallback(async () => {
    if (saving) {
      return;
    }
    setSaving(true);
    setFailed(false);
    try {
      const result = await localLlmApi.setLlamaBuild(null);
      setCurrent(result.directory);
      setDirectory('');
      setMessage(
        result.restartRequired
          ? t('llm.已清除自定义构建，请在下次启动或重载引擎后生效。')
          : t('llm.已清除自定义构建并重启当前引擎。'),
      );
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }, [saving, t]);

  // 保存当前模型的固定构建
  const handleSetModelBuild = useCallback(async () => {
    if (modelSaving || !activeModelId) {
      return;
    }
    if (!modelBuildDir.trim()) {
      setMessage(t('llm.请输入模型级固定构建目录'));
      return;
    }
    setModelSaving(true);
    setFailed(false);
    try {
      const result = await localLlmApi.setModelBuild(activeModelId, modelBuildDir.trim());
      setModelBuildDir(result.directory ?? '');
      setMessage(t('llm.模型固定构建已保存，下次加载该模型时切换引擎。'));
    } catch {
      setFailed(true);
    } finally {
      setModelSaving(false);
    }
  }, [activeModelId, modelBuildDir, modelSaving, t]);

  // 清除当前模型的固定构建
  const handleClearModelBuild = useCallback(async () => {
    if (modelSaving || !activeModelId) {
      return;
    }
    setModelSaving(true);
    setFailed(false);
    try {
      await localLlmApi.setModelBuild(activeModelId, null);
      setModelBuildDir('');
      setMessage(t('llm.模型固定构建已清除，该模型将使用全局构建。'));
    } catch {
      setFailed(true);
    } finally {
      setModelSaving(false);
    }
  }, [activeModelId, modelSaving, t]);

  // 清除全部模型的固定构建
  const handleClearAllModelBuilds = useCallback(async () => {
    if (modelSaving) {
      return;
    }
    setModelSaving(true);
    setFailed(false);
    try {
      for (const model of props.snapshot.models) {
        await localLlmApi.setModelBuild(model.id, null);
      }
      setModelBuildDir('');
      setMessage(t('llm.已清除全部模型固定构建，模型将使用全局构建。'));
    } catch {
      setFailed(true);
    } finally {
      setModelSaving(false);
    }
  }, [modelSaving, props.snapshot.models, t]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.llama.cpp 构建目录')}
      footer={null}
      width={640}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {loading ? (
        <Hint>{t('llm.正在读取当前构建目录…')}</Hint>
      ) : (
        <>
          <Hint>
            {t('llm.当前：{{p0}}', { p0: current ?? t('llm.模块随附构建') })}
          </Hint>
          <Hint>
            {t('llm.填写包含 llama-server.exe（或 llama-server）的 llama.cpp 构建目录；工具会优先使用该目录。修改需要重新启动或重载引擎后生效。')}
          </Hint>
          <Input
            value={directory}
            placeholder={t('llm.例如 D:\\\\llama.cpp\\\\build\\\\bin')}
            disabled={saving}
            onChange={(event) => setDirectory(event.target.value)}
          />
          <ActionRow>
            <Button
              type="primary"
              loading={saving}
              disabled={saving}
              onClick={() => {
                void handleSet();
              }}
            >
              {t('llm.保存构建目录')}
            </Button>
            <Button
              icon={<DeleteOutlined />}
              loading={saving}
              disabled={saving || current === null}
              onClick={() => {
                void handleClear();
              }}
            >
              {t('llm.清除自定义构建')}
            </Button>
          </ActionRow>
          <SectionDivider />
          <Hint>{t('llm.模型级固定构建（可选）：优先于全局构建；下次加载该模型时切换引擎。')}</Hint>
          <Select
            value={activeModelId || undefined}
            options={modelOptions}
            placeholder={t('llm.选择模型')}
            disabled={modelSaving}
            onChange={setSelectedModelId}
          />
          <ActionRow>
            <Input
              value={modelBuildDir}
              placeholder={t('llm.例如 D:\\\\llama.cpp\\\\build-b-cuda')}
              disabled={modelSaving}
              onChange={(event) => setModelBuildDir(event.target.value)}
            />
            <Button
              type="primary"
              loading={modelSaving}
              disabled={modelSaving || !activeModelId}
              onClick={() => {
                void handleSetModelBuild();
              }}
            >
              {t('llm.保存模型构建')}
            </Button>
            <Button
              icon={<DeleteOutlined />}
              loading={modelSaving}
              disabled={modelSaving || !activeModelId}
              onClick={() => {
                void handleClearModelBuild();
              }}
            >
              {t('llm.清除模型构建')}
            </Button>
            <Button
              loading={modelSaving}
              disabled={modelSaving || props.snapshot.models.length === 0}
              onClick={() => {
                void handleClearAllModelBuilds();
              }}
            >
              {t('llm.清除全部模型构建')}
            </Button>
          </ActionRow>
          <LlamaBuildUpdateSection />
          {failed ? <StatusText>{t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`)}</StatusText> : null}
          {message ? <StatusText>{message}</StatusText> : null}
        </>
      )}
    </Modal>
  );
}
