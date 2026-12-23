// info 本地模型下载源设置
// info 空值表示官方 HuggingFace，可填写兼容镜像地址

import { Button, Input } from 'antd';
import type { TFunction } from '../../../i18n/types';

/** 下载源设置属性 */
interface LocalModelMirrorSourceProps {
  /** 当前输入值 */
  value: string;
  /** 保存中 */
  saving: boolean;
  /** 翻译函数 */
  t: TFunction;
  /** 输入变更 */
  onChange: (value: string) => void;
  /** 保存 */
  onSave: () => void;
}

/** 下载源设置 */
export function LocalModelMirrorSource(props: LocalModelMirrorSourceProps) {
  const { value, saving, t, onChange, onSave } = props;

  return (
    <div className="ref-local-model-mirror">
      <span className="ref-local-model-mirror-label">
        {t('settings.localModels.mirrorLabel')}
      </span>
      <div className="ref-local-model-mirror-row">
        <Input
          className="ref-local-model-mirror-input"
          value={value}
          placeholder={t('settings.localModels.mirrorPlaceholder')}
          aria-label={t('settings.localModels.mirrorLabel')}
          allowClear
          onChange={(event) => onChange(event.target.value)}
        />
        <Button type="primary" loading={saving} onClick={onSave}>
          {t('settings.localModels.mirrorSave')}
        </Button>
      </div>
      <span className="ref-local-model-mirror-hint">
        {t('settings.localModels.mirrorHint')}
      </span>
    </div>
  );
}
