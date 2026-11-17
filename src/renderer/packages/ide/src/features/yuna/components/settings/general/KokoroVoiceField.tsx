/** Kokoro 音色选择字段（设置面板与入口覆盖共用） */

import { useMemo } from 'react';
import {
  KOKORO_VOICES,
  resolveKokoroVoice,
} from '../../../../../../../../../shared/ide/kokoroVoice';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';
import { FieldHint, FieldLabel, FieldRow } from './generalVoiceSection.styles';

/** Kokoro 音色字段属性 */
export interface KokoroVoiceFieldProps {
  /** 表单控件 id */
  id: string;
  /** 当前音色（空串表示默认） */
  value: string;
  /** 是否禁用 */
  disabled?: boolean;
  /** 音色变更 */
  onChange: (voice: string) => void;
}

/**
 * Kokoro 音色选择字段
 */
export function KokoroVoiceField({ id, value, disabled, onChange }: KokoroVoiceFieldProps) {
  const { t } = useI18n();
  /** 音色下拉选项 */
  const options = useMemo(
    () => KOKORO_VOICES.map((voice) => ({ value: voice.id, label: voice.label })),
    [],
  );

  return (
    <FieldRow>
      <FieldLabel htmlFor={id}>{t('settings.general.voiceKokoroVoice')}</FieldLabel>
      <VoidSelect
        id={id}
        ariaLabel={t('settings.general.voiceKokoroVoice')}
        value={resolveKokoroVoice(value)}
        disabled={disabled}
        options={options}
        onChange={onChange}
      />
      <FieldHint>{t('settings.general.voiceKokoroVoiceHint')}</FieldHint>
    </FieldRow>
  );
}
