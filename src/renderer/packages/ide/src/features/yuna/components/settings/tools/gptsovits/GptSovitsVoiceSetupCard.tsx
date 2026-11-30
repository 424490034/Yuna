// info GPT-SoVITS 音色配置入口卡：点击按钮打开音色添加抽屉

import { Button } from 'antd';
import type { GptSovitsStatusPayload } from '../../../../../../../../../../shared/ide/gptsovits';
import { useI18n } from '../../../../i18n';

/** 音色配置入口卡入参 */
export interface GptSovitsVoiceSetupCardProps {
  /** 聚合状态 */
  status: GptSovitsStatusPayload | null;
  /** 打开新增音色抽屉 */
  onAdd: () => void;
}

/**
 * GPT-SoVITS 音色配置入口卡
 */
export function GptSovitsVoiceSetupCard(props: GptSovitsVoiceSetupCardProps) {
  const { status, onAdd } = props;
  const { t } = useI18n();
  /** 是否已有引擎 */
  const engineReady = status?.engine.installed === true;

  return (
    <section className="ref-settings-agent-card ref-gptsovits-card">
      <div className="ref-settings-agent-card-title">{t('settings.gptsovits.voiceAdd')}</div>
      <p className="ref-settings-agent-card-desc">{t('settings.gptsovits.voiceDesc')}</p>
      {!engineReady ? (
        <p className="ref-gptsovits-muted">{t('settings.gptsovits.engineRequired')}</p>
      ) : null}
      <div className="ref-gptsovits-actions">
        <Button size="small" type="primary" disabled={!engineReady} onClick={onAdd}>
          {t('settings.gptsovits.addVoice')}
        </Button>
      </div>
    </section>
  );
}
