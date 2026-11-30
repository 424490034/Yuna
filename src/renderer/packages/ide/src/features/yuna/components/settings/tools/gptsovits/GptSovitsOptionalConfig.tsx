// info GPT-SoVITS 可选配置入口卡：点击编辑按钮打开可选配置抽屉

import { useCallback, useState } from 'react';
import { Button } from 'antd';
import type { GptSovitsStatusPayload } from '../../../../../../../../../../shared/ide/gptsovits';
import { useI18n } from '../../../../i18n';
import { GptSovitsOptionalDrawer } from './GptSovitsOptionalDrawer';

/** 可选配置入口卡入参 */
export interface GptSovitsOptionalConfigProps {
  /** 聚合状态 */
  status: GptSovitsStatusPayload | null;
  /** 保存配置 */
  onSave: (patch: Record<string, unknown>) => Promise<void>;
}

/**
 * GPT-SoVITS 可选配置入口卡
 */
export function GptSovitsOptionalConfig(props: GptSovitsOptionalConfigProps) {
  const { status, onSave } = props;
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  /** 打开可选配置抽屉 */
  const handleOpen = useCallback(() => setOpen(true), []);

  /** 关闭可选配置抽屉 */
  const handleClose = useCallback(() => setOpen(false), []);

  return (
    <>
      <section className="ref-settings-agent-card ref-gptsovits-card">
        <div className="ref-gptsovits-card-head">
          <div className="ref-settings-agent-card-title">{t('settings.gptsovits.optionalTitle')}</div>
          <Button size="small" onClick={handleOpen}>
            {t('common.edit')}
          </Button>
        </div>
        <p className="ref-settings-agent-card-desc">{t('settings.gptsovits.optionalDesc')}</p>
      </section>
      <GptSovitsOptionalDrawer
        open={open}
        status={status}
        onSave={onSave}
        onClose={handleClose}
      />
    </>
  );
}
