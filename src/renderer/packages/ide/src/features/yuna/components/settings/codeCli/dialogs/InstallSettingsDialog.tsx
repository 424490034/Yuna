// info 下载源设置对话框（GitHub 镜像 / npm / pip 源 / token / 签名校验）
// info 字段留空 = 不覆盖（走中国区自动兜底或官方源）；verifySignatures 默认关闭（隔离环境 aqua 校验常失败）
// info 平移改点：readLocal/writeLocal → useBinaryInstallPreference（nodeServer AIControl 读写，落主进程安装管线同口径存储）
import { useEffect, useState } from 'react';
import { Alert, Button, Switch } from 'antd';
import { EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons';
import { useI18n } from '../../../../i18n';
import type { BinaryInstallSettings } from '../../../../../../../../../../shared/types/binary';
import { useBinaryInstallPreference } from '../../../../hooks/codeCli/useBinaryInstallPreference';
import {
  GITHUB_MIRROR_PRESETS,
  NPM_REGISTRY_PRESETS,
  PIP_INDEX_PRESETS,
  isValidInstallUrl,
} from '../binaryInstallPresets';
import type { BinaryInstallPreset } from '../binaryInstallPresets';
import { SettingsOverlayDrawer } from '../../SettingsOverlayShells';
import { FieldLabel, FormSection } from './configEdit.styles';
import { getPopupContainerOfTrigger } from './configEdit.utils';
import {
  FieldHint,
  PresetSelect,
  SwitchLabel,
  SwitchRow,
  UrlInput,
  UrlRow,
} from './installSettings.styles';

// info 对话框接口
export interface InstallSettingsDialogProps {
  // info 是否可见
  open: boolean;
  // info 关闭回调
  onClose: () => void;
  // info 弹窗挂载容器（独立窗口内挂到窗口容器，未传时走 antd 默认）
  containerEl?: HTMLElement | null;
}

// info 字段默认值（留空 = 不覆盖走自动选择；verifySignatures 默认 false 与后端一致）
const EMPTY_SETTINGS: BinaryInstallSettings = {
  npmRegistry: '',
  githubMirror: '',
  pipIndexUrl: '',
  githubToken: '',
  verifySignatures: false,
};

// info 预设 URL → i18n key 映射（预设常量 label 为既有契约，展示文案统一走 i18n）
const PRESET_LABEL_KEY_BY_URL: Record<string, string> = {
  '': 'settings.codeCli.dialog.installSettings.preset.default',
  'https://ghfast.top': 'settings.codeCli.dialog.installSettings.preset.ghfast',
  'https://ghproxy.net': 'settings.codeCli.dialog.installSettings.preset.ghproxy',
  'https://registry.npmmirror.com': 'settings.codeCli.dialog.installSettings.preset.npmmirror',
  'https://registry.npmjs.org': 'settings.codeCli.dialog.installSettings.preset.npmOfficial',
  'https://pypi.tuna.tsinghua.edu.cn/simple': 'settings.codeCli.dialog.installSettings.preset.tuna',
  'https://mirrors.aliyun.com/pypi/simple/': 'settings.codeCli.dialog.installSettings.preset.aliyun',
  'https://pypi.org/simple': 'settings.codeCli.dialog.installSettings.preset.pypi',
};

// info 下载源设置对话框
export function InstallSettingsDialog({ open, onClose, containerEl }: InstallSettingsDialogProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 已持久化设置（AIControl 存储，挂载查询 + 乐观写入）
  const [settings, setSettings] = useBinaryInstallPreference();
  // info 本地编辑缓冲（打开时从持久化设置回显，保存时统一提交）
  const [draft, setDraft] = useState<BinaryInstallSettings>(EMPTY_SETTINGS);
  // info token 显隐
  const [showToken, setShowToken] = useState(false);
  // info URL 校验错误
  const [urlError, setUrlError] = useState('');

  // info 打开对话框时回显已保存设置（含异步查询完成后的首次回填）
  useEffect(() => {
    if (!open) return;
    setDraft({
      npmRegistry: settings?.npmRegistry ?? '',
      githubMirror: settings?.githubMirror ?? '',
      pipIndexUrl: settings?.pipIndexUrl ?? '',
      githubToken: settings?.githubToken ?? '',
      verifySignatures: settings?.verifySignatures === true,
    });
    setShowToken(false);
    setUrlError('');
  }, [open, settings]);

  // info 预设下拉选项（label 走 i18n 映射，未覆盖的 URL 回退常量 label）
  const presetOptions = (presets: readonly BinaryInstallPreset[]) =>
    presets.map((preset) => ({
      label: t(PRESET_LABEL_KEY_BY_URL[preset.url] ?? preset.label),
      value: preset.url,
    }));

  // info 更新单个字段
  const updateField = (key: keyof BinaryInstallSettings, value: string | boolean) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  // info 保存：校验非空 URL 字段，通过后写入 AIControl（乐观提交，与旧蓝本保存时机一致）
  const handleSave = () => {
    const invalidUrl = [
      { label: t('settings.codeCli.dialog.installSettings.githubMirrorLabel'), url: draft.githubMirror },
      { label: t('settings.codeCli.dialog.installSettings.npmLabel'), url: draft.npmRegistry },
      { label: t('settings.codeCli.dialog.installSettings.pipLabel'), url: draft.pipIndexUrl },
    ].find((item) => item.url && !isValidInstallUrl(item.url));
    if (invalidUrl) {
      setUrlError(t('settings.codeCli.dialog.installSettings.invalidUrl', { label: invalidUrl.label }));
      return;
    }
    // info 写入 AIControl 存储（对象本身，不 JSON 序列化；后端安装管线同口径读取）
    setSettings(draft);
    onClose();
  };

  return (
    <SettingsOverlayDrawer
      open={open}
      onClose={onClose}
      title={t('settings.codeCli.dialog.installSettings.title')}
      width={480}
      maskClosable={false}
      getContainer={containerEl ?? undefined}
      footer={
        <div className="ref-builtin-tool-actions">
          <Button onClick={onClose}>{t('settings.codeCli.panel.cancelText')}</Button>
          <Button type="primary" onClick={handleSave}>
            {t('settings.codeCli.dialog.save')}
          </Button>
        </div>
      }
    >
      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.installSettings.githubMirrorLabel')}</FieldLabel>
        <UrlRow>
          <PresetSelect
            placeholder={t('settings.codeCli.dialog.installSettings.presetPlaceholder')}
            onChange={(value: string) => updateField('githubMirror', value)}
            options={presetOptions(GITHUB_MIRROR_PRESETS)}
            getPopupContainer={getPopupContainerOfTrigger}
          />
          <UrlInput
            placeholder={t('settings.codeCli.dialog.installSettings.githubMirrorPlaceholder')}
            value={draft.githubMirror}
            onChange={(event) => updateField('githubMirror', event.target.value)}
          />
        </UrlRow>
        <FieldHint>{t('settings.codeCli.dialog.installSettings.githubMirrorHint')}</FieldHint>
      </FormSection>

      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.installSettings.npmLabel')}</FieldLabel>
        <UrlRow>
          <PresetSelect
            placeholder={t('settings.codeCli.dialog.installSettings.presetPlaceholder')}
            onChange={(value: string) => updateField('npmRegistry', value)}
            options={presetOptions(NPM_REGISTRY_PRESETS)}
            getPopupContainer={getPopupContainerOfTrigger}
          />
          <UrlInput
            placeholder={t('settings.codeCli.dialog.installSettings.npmPlaceholder')}
            value={draft.npmRegistry}
            onChange={(event) => updateField('npmRegistry', event.target.value)}
          />
        </UrlRow>
        <FieldHint>{t('settings.codeCli.dialog.installSettings.npmHint')}</FieldHint>
      </FormSection>

      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.installSettings.pipLabel')}</FieldLabel>
        <UrlRow>
          <PresetSelect
            placeholder={t('settings.codeCli.dialog.installSettings.presetPlaceholder')}
            onChange={(value: string) => updateField('pipIndexUrl', value)}
            options={presetOptions(PIP_INDEX_PRESETS)}
            getPopupContainer={getPopupContainerOfTrigger}
          />
          <UrlInput
            placeholder={t('settings.codeCli.dialog.installSettings.pipPlaceholder')}
            value={draft.pipIndexUrl}
            onChange={(event) => updateField('pipIndexUrl', event.target.value)}
          />
        </UrlRow>
        <FieldHint>{t('settings.codeCli.dialog.installSettings.pipHint')}</FieldHint>
      </FormSection>

      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.installSettings.tokenLabel')}</FieldLabel>
        <UrlRow>
          <UrlInput
            type={showToken ? 'text' : 'password'}
            autoComplete="off"
            placeholder={t('settings.codeCli.dialog.installSettings.tokenPlaceholder')}
            value={draft.githubToken}
            onChange={(event) => updateField('githubToken', event.target.value)}
          />
          <Button
            icon={showToken ? <EyeInvisibleOutlined /> : <EyeOutlined />}
            onClick={() => setShowToken((current) => !current)}
            aria-label={t(
              showToken
                ? 'settings.codeCli.dialog.installSettings.hideToken'
                : 'settings.codeCli.dialog.installSettings.showToken',
            )}
          />
        </UrlRow>
        <FieldHint>{t('settings.codeCli.dialog.installSettings.tokenHint')}</FieldHint>
      </FormSection>

      <FormSection>
        <SwitchRow>
          <SwitchLabel>
            <FieldLabel>{t('settings.codeCli.dialog.installSettings.verifyLabel')}</FieldLabel>
            <FieldHint>{t('settings.codeCli.dialog.installSettings.verifyHint')}</FieldHint>
          </SwitchLabel>
          <Switch
            checked={draft.verifySignatures}
            onChange={(checked) => updateField('verifySignatures', checked)}
          />
        </SwitchRow>
      </FormSection>

      {urlError && <Alert type="error" showIcon message={urlError} />}
    </SettingsOverlayDrawer>
  );
}
