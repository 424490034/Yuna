/**
 * 「桌宠」峰谷计价字段组：全局模式/倍数/时段 + 节假日/补班日编辑。
 */

import { useCallback, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { PeakHoursSpec, PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { CN_STATUTORY_HOLIDAYS, CN_STATUTORY_WORKDAYS } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { useI18n } from '../../../i18n';
import { GroupTitle, FieldHint, NumberInput, ActionsRow } from './generalPetSection.styles';
import {
  PeakModeRow,
  PeakModeOption,
  PeakHoursRow,
  PeakHourInput,
  PeakDash,
  DateListEditor,
  DateListTag,
  DateListInput,
  DateListAddButton,
  DateTagDelete,
} from './generalPetSection.styles';

/** 峰谷字段组入参 */
export interface GeneralPetPeakFieldsProps {
  /** 当前设置快照（容器已保证非空） */
  settings: PetSettings;
  /** 是否存在在途保存请求 */
  saving: boolean;
  /** 字段补丁持久化（容器下发） */
  persistField: (patch: Partial<PetSettings>, fieldKey: string) => void;
}

/** 时段输入键 */
type HourKey = 'start' | 'end';

/** 「桌宠」峰谷计价字段组 */
export function GeneralPetPeakFields({ settings, saving, persistField }: GeneralPetPeakFieldsProps) {
  const { t } = useI18n();
  /** 新节假日草稿 */
  const [holidayDraft, setHolidayDraft] = useState('');
  /** 新补班日草稿 */
  const [workdayDraft, setWorkdayDraft] = useState('');

  /** 峰谷模式切换 */
  const onModeChange = useCallback(
    (mode: PetSettings['peakMode']) => {
      persistField({ peakMode: mode }, 'peakMode');
    },
    [persistField],
  );

  /** 全局倍数变更（1-10） */
  const onMultiplierChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const raw = Number(e.target.value);
      if (!Number.isFinite(raw)) {
        return;
      }
      persistField({ peakMultiplier: Math.min(10, Math.max(1, raw)) }, 'peakMultiplier');
    },
    [persistField],
  );

  /** 时段端点变更（更新指定段指定端） */
  const makeHourChange = useCallback(
    (index: number, key: HourKey) =>
      (e: ChangeEvent<HTMLInputElement>) => {
        const raw = Number(e.target.value);
        if (!Number.isFinite(raw)) {
          return;
        }
        const spec: PeakHoursSpec = settings.peakHours.map((seg, i) =>
          i === index ? { ...seg, [key]: Math.min(24, Math.max(0, Math.round(raw))) } : seg,
        );
        // info end<=start 的段剔除（防倒挂）
        const valid = spec.filter((seg) => seg.end > seg.start);
        persistField({ peakHours: valid }, 'peakHours');
      },
    [settings.peakHours, persistField],
  );

  /** 追加时段段 */
  const addPeakSegment = useCallback(() => {
    persistField(
      { peakHours: [...settings.peakHours, { start: 0, end: 1 }] },
      'peakHours',
    );
  }, [settings.peakHours, persistField]);

  /** 删除时段段 */
  const removePeakSegment = useCallback(
    (index: number) => {
      persistField(
        { peakHours: settings.peakHours.filter((_, i) => i !== index) },
        'peakHours',
      );
    },
    [settings.peakHours, persistField],
  );

  /** 日期表增删（list=当前表；merged=合并内置表展示） */
  const addToDates = useCallback(
    (field: 'holidays' | 'workdays', value: string) => {
      const trimmed = value.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        return;
      }
      const current = settings[field];
      if (current.includes(trimmed)) {
        return;
      }
      persistField({ [field]: [...current, trimmed] } as Partial<PetSettings>, field);
    },
    [settings, persistField],
  );

  const removeFromDates = useCallback(
    (field: 'holidays' | 'workdays', value: string) => {
      persistField(
        { [field]: settings[field].filter((d) => d !== value) } as Partial<PetSettings>,
        field,
      );
    },
    [settings, persistField],
  );

  /** 合并内置表（内置条目带标记不可删） */
  const builtinHolidays = CN_STATUTORY_HOLIDAYS;
  const builtinWorkdays = CN_STATUTORY_WORKDAYS;

  return (
    <>
      <GroupTitle>{t('settings.general.pet.peak.title')}</GroupTitle>
      <FieldHint>{t('settings.general.pet.peak.hint')}</FieldHint>
      <PeakModeRow>
        {(['off', 'multiplier', 'explicit'] as const).map((mode) => (
          <PeakModeOption
            key={mode}
            $active={settings.peakMode === mode}
            onClick={() => onModeChange(mode)}
          >
            {t(`settings.general.pet.peak.mode.${mode}`)}
          </PeakModeOption>
        ))}
      </PeakModeRow>
      {settings.peakMode === 'multiplier' && (
        <PeakHoursRow>
          <span>{t('settings.general.pet.peak.multiplier')}</span>
          <NumberInput
            value={settings.peakMultiplier}
            onChange={onMultiplierChange}
            disabled={saving}
          />
          <span>×</span>
        </PeakHoursRow>
      )}
      {settings.peakMode !== 'off' && (
        <>
          <FieldHint>{t('settings.general.pet.peak.hoursHint')}</FieldHint>
          {settings.peakHours.map((seg, index) => (
            <PeakHoursRow key={`${seg.start}-${seg.end}-${index}`}>
              <PeakHourInput
                value={seg.start}
                onChange={makeHourChange(index, 'start')}
                disabled={saving}
              />
              <PeakDash>–</PeakDash>
              <PeakHourInput
                value={seg.end}
                onChange={makeHourChange(index, 'end')}
                disabled={saving}
              />
              <span>{t('settings.general.pet.peak.hourUnit')}</span>
              <DateTagDelete onClick={() => removePeakSegment(index)} disabled={saving}>
                {t('settings.general.pet.pricing.delete')}
              </DateTagDelete>
            </PeakHoursRow>
          ))}
          <ActionsRow>
            <DateListAddButton onClick={addPeakSegment} disabled={saving}>
              {t('settings.general.pet.peak.addSegment')}
            </DateListAddButton>
          </ActionsRow>

          <FieldHint>{t('settings.general.pet.peak.holidaysHint')}</FieldHint>
          <DateListEditor>
            {[...new Set([...builtinHolidays, ...settings.holidays])].map((date) => {
              const builtin = builtinHolidays.includes(date);
              return (
                <DateListTag key={date} $builtin={builtin}>
                  {date}
                  {!builtin && (
                    <DateTagDelete onClick={() => removeFromDates('holidays', date)} disabled={saving}>
                      ×
                    </DateTagDelete>
                  )}
                </DateListTag>
              );
            })}
          </DateListEditor>
          <DateListInput
            value={holidayDraft}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setHolidayDraft(e.target.value)}
            placeholder={t('settings.general.pet.peak.datePlaceholder')}
          />
          <DateListAddButton
            onClick={() => {
              addToDates('holidays', holidayDraft);
              setHolidayDraft('');
            }}
            disabled={saving}
          >
            {t('settings.general.pet.peak.addDate')}
          </DateListAddButton>

          <FieldHint>{t('settings.general.pet.peak.workdaysHint')}</FieldHint>
          <DateListEditor>
            {[...new Set([...builtinWorkdays, ...settings.workdays])].map((date) => {
              const builtin = builtinWorkdays.includes(date);
              return (
                <DateListTag key={date} $builtin={builtin}>
                  {date}
                  {!builtin && (
                    <DateTagDelete onClick={() => removeFromDates('workdays', date)} disabled={saving}>
                      ×
                    </DateTagDelete>
                  )}
                </DateListTag>
              );
            })}
          </DateListEditor>
          <DateListInput
            value={workdayDraft}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setWorkdayDraft(e.target.value)}
            placeholder={t('settings.general.pet.peak.datePlaceholder')}
          />
          <DateListAddButton
            onClick={() => {
              addToDates('workdays', workdayDraft);
              setWorkdayDraft('');
            }}
            disabled={saving}
          >
            {t('settings.general.pet.peak.addDate')}
          </DateListAddButton>
        </>
      )}
    </>
  );
}
