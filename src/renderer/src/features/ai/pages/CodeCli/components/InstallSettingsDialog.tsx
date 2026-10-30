// info 下载源设置对话框（GitHub 镜像 / npm / pip 源 / token / 签名校验）
// info 字段留空 = 不覆盖（走中国区自动兜底或官方源）；verifySignatures 默认关闭（Windows 隔离环境 aqua 校验常失败）
import { useEffect, useState } from 'react';
import styled from 'styled-components';
import { Alert, Button, Input, Select, Switch } from 'antd';
import { EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import type { BinaryInstallSettings } from '../../../../../../../shared/types/binary';
import { BINARY_INSTALL_PREFERENCE_KEY } from '../../../../../../../shared/data/presets/binaryTools';
import {
  GITHUB_MIRROR_PRESETS,
  NPM_REGISTRY_PRESETS,
  PIP_INDEX_PRESETS,
  isValidInstallUrl,
} from '../constants/binaryInstallPresets';
import { usePreference } from '../../../../../hooks/usePreference';

// info 对话框接口
export interface InstallSettingsDialogProps {
  // info 是否可见
  open: boolean;
  // info 关闭回调
  onClose: () => void;
}

// info 字段默认值（留空 = 不覆盖走自动选择；verifySignatures 默认 false 与后端一致）
const EMPTY_SETTINGS: BinaryInstallSettings = {
  npmRegistry: '',
  githubMirror: '',
  pipIndexUrl: '',
  githubToken: '',
  verifySignatures: false,
};

// info 表单字段容器
const FormSection = styled.div`
  margin-bottom: 16px;
`;

// info 字段标签
const FieldLabel = styled.div`
  margin-bottom: 6px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 字段说明
const FieldHint = styled.div`
  margin-top: 6px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  line-height: 1.6;
`;

// info URL 输入 + 预设下拉行
const UrlRow = styled.div`
  display: flex;
  gap: 8px;
`;

// info 预设下拉（固定宽度，仅用于填入预设值；显式 string 泛型保持 onChange 推断）
const PresetSelect = styled(Select<string>)`
  width: 140px;
  flex-shrink: 0;
`;

// info URL 输入框（占满剩余宽度）
const UrlInput = styled(Input)`
  flex: 1;
`;

// info 开关行（标签区 + 开关两端分布）
const SwitchRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

// info 开关标签区（标题 + 说明）
const SwitchLabel = styled.div`
  flex: 1;
`;

/** 下载源设置对话框 */
export function InstallSettingsDialog({
  open,
  onClose,
}: InstallSettingsDialogProps) {
  // info 已持久化设置（乐观更新）
  const [settings, setSettings] = usePreference<BinaryInstallSettings>(
    BINARY_INSTALL_PREFERENCE_KEY,
  );
  // info 本地编辑缓冲（打开时从持久化设置回显，保存时统一提交）
  const [draft, setDraft] = useState<BinaryInstallSettings>(EMPTY_SETTINGS);
  // info token 显隐
  const [showToken, setShowToken] = useState(false);
  // info URL 校验错误
  const [urlError, setUrlError] = useState('');

  // info 打开对话框时回显已保存设置（含异步加载完成后的首次回填）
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

  // info 更新单个字段
  const updateField = (
    key: keyof BinaryInstallSettings,
    value: string | boolean,
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  // info 保存：校验非空 URL 字段，通过后写入 AIControl
  const handleSave = () => {
    const invalidUrl = [
      { label: 'GitHub 下载镜像', url: draft.githubMirror },
      { label: 'npm 镜像', url: draft.npmRegistry },
      { label: 'pip 镜像', url: draft.pipIndexUrl },
    ].find((item) => item.url && !isValidInstallUrl(item.url));
    if (invalidUrl) {
      setUrlError(`「${invalidUrl.label}」不是合法的 http(s) 地址`);
      return;
    }
    setSettings(draft);
    onClose();
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title="下载源设置"
      mask={{ closable: false }}
      getContainer={() => getAiWindowContainer()}
      footer={[
        <Button key="cancel" onClick={onClose}>
          取消
        </Button>,
        <Button key="save" type="primary" onClick={handleSave}>
          保存
        </Button>,
      ]}
    >
      <FormSection>
        <FieldLabel>GitHub 下载镜像</FieldLabel>
        <UrlRow>
          <PresetSelect
            placeholder="预设"
            onChange={(value: string) => updateField('githubMirror', value)}
            options={GITHUB_MIRROR_PRESETS.map((preset) => ({
              label: preset.label,
              value: preset.url,
            }))}
          />
          <UrlInput
            placeholder="https://ghfast.top（留空不加速，GitHub API 仍直连）"
            value={draft.githubMirror}
            onChange={(event) =>
              updateField('githubMirror', event.target.value)
            }
          />
        </UrlRow>
        <FieldHint>
          GitHub releases 下载走该镜像前缀；仅影响二进制下载，API
          查询仍直连官方。
        </FieldHint>
      </FormSection>

      <FormSection>
        <FieldLabel>npm 镜像</FieldLabel>
        <UrlRow>
          <PresetSelect
            placeholder="预设"
            onChange={(value: string) => updateField('npmRegistry', value)}
            options={NPM_REGISTRY_PRESETS.map((preset) => ({
              label: preset.label,
              value: preset.url,
            }))}
          />
          <UrlInput
            placeholder="https://registry.npmmirror.com（留空自动选择）"
            value={draft.npmRegistry}
            onChange={(event) => updateField('npmRegistry', event.target.value)}
          />
        </UrlRow>
        <FieldHint>
          npm 包下载源；留空时按区域自动兜底（中国区走 npmmirror）。
        </FieldHint>
      </FormSection>

      <FormSection>
        <FieldLabel>pip 镜像</FieldLabel>
        <UrlRow>
          <PresetSelect
            placeholder="预设"
            onChange={(value: string) => updateField('pipIndexUrl', value)}
            options={PIP_INDEX_PRESETS.map((preset) => ({
              label: preset.label,
              value: preset.url,
            }))}
          />
          <UrlInput
            placeholder="https://pypi.tuna.tsinghua.edu.cn/simple（留空自动选择）"
            value={draft.pipIndexUrl}
            onChange={(event) => updateField('pipIndexUrl', event.target.value)}
          />
        </UrlRow>
        <FieldHint>
          Python 包下载源；留空时按区域自动兜底（中国区走清华 TUNA）。
        </FieldHint>
      </FormSection>

      <FormSection>
        <FieldLabel>GitHub Token</FieldLabel>
        <UrlRow>
          <UrlInput
            type={showToken ? 'text' : 'password'}
            autoComplete="off"
            placeholder="可选：提升 GitHub API 未认证限额（60 次/小时）"
            value={draft.githubToken}
            onChange={(event) => updateField('githubToken', event.target.value)}
          />
          <Button
            icon={showToken ? <EyeInvisibleOutlined /> : <EyeOutlined />}
            onClick={() => setShowToken((current) => !current)}
            aria-label={showToken ? '隐藏 token' : '显示 token'}
          />
        </UrlRow>
        <FieldHint>
          仅在显式配置时注入安装子进程，不会透传系统环境中的
          token（防泄漏进日志）。
        </FieldHint>
      </FormSection>

      <FormSection>
        <SwitchRow>
          <SwitchLabel>
            <FieldLabel>校验下载签名</FieldLabel>
            <FieldHint>
              开启后对 GitHub releases 二进制做 aqua
              签名校验（TUF/Sigstore）。默认关闭：隔离 Windows
              环境中签名校验常失败。
            </FieldHint>
          </SwitchLabel>
          <Switch
            checked={draft.verifySignatures}
            onChange={(checked) => updateField('verifySignatures', checked)}
          />
        </SwitchRow>
      </FormSection>

      {urlError && <Alert type="error" showIcon title={urlError} />}
    </Modal>
  );
}
