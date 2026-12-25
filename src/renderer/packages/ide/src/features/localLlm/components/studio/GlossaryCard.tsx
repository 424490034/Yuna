/**
 * 术语速查卡：展示常见本地模型术语的通俗解释。
 */
import type { ReactElement } from 'react';
import { TERM_ENTRIES } from '../../utils/termGlossary';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { CardTitle, FieldRow, FieldText, SettingsCard } from './settingsStyled';

// 术语速查卡
export function GlossaryCard(): ReactElement {
  // 读取当前界面语言的翻译函数
  const t = useLocalLlmT();
  return (
    <SettingsCard>
      <CardTitle>{t('llm.术语速查')}</CardTitle>
      {TERM_ENTRIES.map((entry) => (
        <FieldRow key={entry.id}>
          <FieldText>
            <strong>{t('llm.' + entry.term)}</strong>
            <span>{t('llm.' + entry.detail)}</span>
          </FieldText>
        </FieldRow>
      ))}
    </SettingsCard>
  );
}
