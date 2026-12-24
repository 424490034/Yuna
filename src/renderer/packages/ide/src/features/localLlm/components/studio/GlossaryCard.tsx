/**
 * 术语速查卡：展示常见本地模型术语的通俗解释。
 */
import type { ReactElement } from 'react';
import { TERM_ENTRIES } from '../../utils/termGlossary';
import { CardTitle, FieldRow, FieldText, SettingsCard } from './settingsStyled';

// 术语速查卡
export function GlossaryCard(): ReactElement {
  return (
    <SettingsCard>
      <CardTitle>术语速查</CardTitle>
      {TERM_ENTRIES.map((entry) => (
        <FieldRow key={entry.id}>
          <FieldText>
            <strong>{entry.term}</strong>
            <span>{entry.detail}</span>
          </FieldText>
        </FieldRow>
      ))}
    </SettingsCard>
  );
}
