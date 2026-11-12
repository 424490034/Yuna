// info GPT-SoVITS 音色列表卡：切换默认、试听、编辑与删除

import { Button } from 'antd';
import type { GptSovitsStatusPayload } from '../../../../../../../../../../shared/ide/gptsovits';
import { useI18n } from '../../../../i18n';

/** 音色列表入参 */
export interface GptSovitsVoiceListCardProps {
  /** 聚合状态 */
  status: GptSovitsStatusPayload | null;
  /** 当前动作 */
  busy: string;
  /** 试听 */
  onPreview: (id: string) => void;
  /** 设为默认 */
  onSetDefault: (id: string) => void;
  /** 编辑 */
  onEdit: (id: string) => void;
  /** 删除 */
  onRemove: (id: string) => void;
}

/** 文件名 */
const baseName = (filePath: string): string => filePath.split(/[\\/]/).pop() ?? filePath;

/**
 * GPT-SoVITS 音色列表
 */
export function GptSovitsVoiceListCard(props: GptSovitsVoiceListCardProps) {
  const { status, busy, onPreview, onSetDefault, onEdit, onRemove } = props;
  const { t } = useI18n();
  const voices = status?.voices.voices ?? [];
  const defaultId = status?.voices.default ?? '';

  return (
    <section className="ref-settings-agent-card ref-gptsovits-card">
      <div className="ref-settings-agent-card-title">{t('settings.gptsovits.voiceListTitle')}</div>
      <p className="ref-settings-agent-card-desc">{t('settings.gptsovits.voiceListDesc')}</p>
      {voices.length === 0 ? (
        <p className="ref-gptsovits-muted">{t('settings.gptsovits.voiceListEmpty')}</p>
      ) : (
        <ul className="ref-gptsovits-voice-list">
          {voices.map((voice) => {
            const isDefault = voice.id === defaultId;
            return (
              <li key={voice.id} className="ref-gptsovits-voice-row">
                <div className="ref-gptsovits-voice-main">
                  <span className="ref-gptsovits-voice-name">{voice.label}</span>
                  {isDefault ? (
                    <span className="ref-mcp-status ref-mcp-status--connected">
                      {t('settings.gptsovits.voiceInUse')}
                    </span>
                  ) : null}
                  <span className="ref-gptsovits-muted" title={voice.gpt}>
                    {baseName(voice.gpt)} · {baseName(voice.sovits)}
                  </span>
                </div>
                <div className="ref-gptsovits-actions">
                  {!isDefault ? (
                    <Button size="small" disabled={Boolean(busy)} onClick={() => onSetDefault(voice.id)}>
                      {t('settings.gptsovits.voiceUse')}
                    </Button>
                  ) : null}
                  <Button size="small" loading={busy === 'voice-preview'} onClick={() => onPreview(voice.id)}>
                    {t('settings.gptsovits.voicePreview')}
                  </Button>
                  <Button size="small" disabled={Boolean(busy)} onClick={() => onEdit(voice.id)}>
                    {t('settings.gptsovits.voiceEditAction')}
                  </Button>
                  <Button
                    size="small"
                    danger
                    disabled={Boolean(busy) || isDefault}
                    onClick={() => onRemove(voice.id)}
                  >
                    {t('settings.gptsovits.voiceRemove')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
