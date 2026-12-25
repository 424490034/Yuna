/**
 * RE 设置窗口：training kit 目录、每轮工具调用轮数上限、新会话默认模型。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Modal, Select, Switch } from 'antd';
import styled from 'styled-components';
import type { ReSettings } from '../../../../../../../../shared/localLlm/rePractice';
import type { WebToolSettings } from '../../../../../../../../shared/localLlm/web';
import { DEFAULT_WEB_SETTINGS, WEB_PROVIDER_LABELS } from '../../../../../../../../shared/localLlm/web';
import type { PythonToolSettings } from '../../../../../../../../shared/localLlm/python';
import { DEFAULT_PYTHON_SETTINGS } from '../../../../../../../../shared/localLlm/python';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 行
const Row = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
`;

// 默认设置
const DEFAULT_SETTINGS: ReSettings = {
  kitDir: '',
  maxToolRounds: 12,
  modelId: '',
  skills: true,
  skillsDir: '',
};

// RE 设置窗口属性
interface ReSettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

// RE 设置窗口
export function ReSettingsDialog(props: ReSettingsDialogProps): ReactElement {
  // 本地模型窗口翻译函数
  const t = useLocalLlmT();
  // 设置
  const [settings, setSettings] = useState<ReSettings>(DEFAULT_SETTINGS);
  // 保存中
  const [saving, setSaving] = useState(false);
  // 网页工具设置
  const [web, setWeb] = useState<WebToolSettings>(DEFAULT_WEB_SETTINGS);
  // Python 工具设置
  const [python, setPython] = useState<PythonToolSettings>(DEFAULT_PYTHON_SETTINGS);

  // 打开时读取设置
  useEffect(() => {
    if (!props.open) return;
    void localLlmApi
      .reSettingsGet()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS));
    void localLlmApi
      .webSettingsGet()
      .then(setWeb)
      .catch(() => setWeb(DEFAULT_WEB_SETTINGS));
    void localLlmApi
      .pythonSettingsGet()
      .then(setPython)
      .catch(() => setPython(DEFAULT_PYTHON_SETTINGS));
  }, [props.open]);

  // 保存
  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      await localLlmApi.reSettingsSave(settings);
      await localLlmApi.webSettingsSave(web);
      await localLlmApi.pythonSettingsSave(python);
      props.onClose();
    } finally {
      setSaving(false);
    }
  }, [props, python, saving, settings, web]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.Reverse engineering 设置')}
      footer={null}
      width={560}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <Field>
        <span>
          {t('llm.training kit 目录（build/tasks.jsonl 与 build/bin/<task id>/）')}
        </span>
        <Input
          value={settings.kitDir}
          placeholder={t('llm.例如 D:\\\\re-training-kit')}
          onChange={(event) =>
            setSettings((previous) => ({ ...previous, kitDir: event.target.value }))
          }
        />
      </Field>
      <Field>
        <span>{t('llm.每轮对话最多调用工具的轮数（1–64）')}</span>
        <InputNumber
          min={1}
          max={64}
          value={settings.maxToolRounds}
          onChange={(value) =>
            setSettings((previous) => ({
              ...previous,
              maxToolRounds: typeof value === 'number' ? value : previous.maxToolRounds,
            }))
          }
        />
      </Field>
      <Field>
        <span>{t('llm.新会话默认模型 ID（留空 = 使用已加载的模型）')}</span>
        <Input
          value={settings.modelId}
          placeholder={t('llm.模型 ID（本地 ID 或租卡 vast/隧道名）')}
          onChange={(event) =>
            setSettings((previous) => ({ ...previous, modelId: event.target.value }))
          }
        />
      </Field>
      <Field>
        <span>{t('llm.网页工具（web_search / fetch_url，接入 RE 工具循环）')}</span>
        <Switch
          checked={web.enabled}
          onChange={(checked) => setWeb((previous) => ({ ...previous, enabled: checked }))}
        />
      </Field>
      <Field>
        <span>{t('llm.在 RE 会话中提供技能（load_skill 工具 + 系统提示技能段）')}</span>
        <Switch
          checked={settings.skills}
          onChange={(checked) => setSettings((previous) => ({ ...previous, skills: checked }))}
        />
      </Field>
      <Field>
        <span>{t('llm.用户技能目录（含 技能名/SKILL.md；留空 = 只用内置技能）')}</span>
        <Input
          value={settings.skillsDir}
          disabled={!settings.skills}
          onChange={(event) =>
            setSettings((previous) => ({ ...previous, skillsDir: event.target.value }))
          }
        />
      </Field>
      <Field>
        <span>{t('llm.搜索提供方')}</span>
        <Select
          value={web.provider}
          disabled={!web.enabled}
          options={Object.entries(WEB_PROVIDER_LABELS).map(([value, label]) => ({
            value,
            label: t('llm.' + label),
          }))}
          onChange={(value: WebToolSettings['provider']) =>
            setWeb((previous) => ({ ...previous, provider: value }))
          }
        />
      </Field>
      {web.provider === 'brave' ? (
        <Field>
          <span>{t('llm.Brave Search API 密钥')}</span>
          <Input.Password
            value={web.braveKey}
            disabled={!web.enabled}
            placeholder={t('llm.填写 Brave API Key（留空则读取环境变量）')}
            onChange={(event) => setWeb((previous) => ({ ...previous, braveKey: event.target.value }))}
          />
        </Field>
      ) : null}
      <Field>
        <span>{t('llm.SearXNG 地址（provider = searxng 时）')}</span>
        <Input
          value={web.searxngUrl}
          disabled={!web.enabled}
          placeholder="http://127.0.0.1:8888"
          onChange={(event) => setWeb((previous) => ({ ...previous, searxngUrl: event.target.value }))}
        />
      </Field>
      <Field>
        <span>{t('llm.允许打开本机 / 内网地址')}</span>
        <Switch
          checked={web.allowLocal}
          disabled={!web.enabled}
          onChange={(checked) => setWeb((previous) => ({ ...previous, allowLocal: checked }))}
        />
      </Field>
      <Field>
        <span>{t('llm.Python 沙箱工具（run_python，接入 RE 工具循环）')}</span>
        <Switch
          checked={python.enabled}
          onChange={(checked) => setPython((previous) => ({ ...previous, enabled: checked }))}
        />
      </Field>
      <Field>
        <span>{t('llm.单次运行最长秒数（5–300）')}</span>
        <InputNumber
          min={5}
          max={300}
          value={python.timeoutSeconds}
          disabled={!python.enabled}
          onChange={(value) =>
            setPython((previous) => ({
              ...previous,
              timeoutSeconds: typeof value === 'number' ? value : previous.timeoutSeconds,
            }))
          }
        />
      </Field>
      <Row>
        <Button onClick={props.onClose}>{t('llm.取消')}</Button>
        <Button type="primary" loading={saving} disabled={saving} onClick={() => void save()}>
          {t('llm.保存设置')}
        </Button>
      </Row>
    </Modal>
  );
}
