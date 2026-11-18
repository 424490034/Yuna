import { t } from '../../../i18n';
import React from 'react';
import type { UnavailablePluginEntry } from '../utils/pluginList';
import { Badge } from '../sectionStyles';
import {
  AvailabilityCount,
  AvailabilityError,
  AvailabilityHeader,
  AvailabilityId,
  AvailabilityName,
  AvailabilityNotice,
  AvailabilityRow,
  AvailabilityTitle,
} from '../availabilityStyles';

/** 插件可用性属性 */
export interface PluginAvailabilityProps {
  /** 不可用插件 */
  items: UnavailablePluginEntry[];
}

/**
 * 插件可用性提示
 * @param props 可用性属性
 * @returns 可用性提示元素
 */
export const PluginAvailability: React.FC<PluginAvailabilityProps> = ({
  items,
}: PluginAvailabilityProps) => {
  if (items.length === 0) {
    return null;
  }
  return (
    <AvailabilityNotice role="status">
      <AvailabilityHeader>
        <AvailabilityTitle>{t('Unavailable plugins')}</AvailabilityTitle>
        <AvailabilityCount>
          {t('{0} items', { '0': items.length })}
        </AvailabilityCount>
      </AvailabilityHeader>
      {items.map((item) => (
        <AvailabilityRow key={item.id}>
          <Badge $tone={item.builtin ? 'muted' : 'warn'}>
            {item.builtin ? t('Built-in') : t('External')}
          </Badge>
          <AvailabilityName>{item.name}</AvailabilityName>
          <AvailabilityId>{item.id}</AvailabilityId>
          {item.error ? (
            <AvailabilityError>{item.error}</AvailabilityError>
          ) : null}
          <Badge $tone={item.builtin ? 'warn' : 'muted'}>
            {item.builtin
              ? t('Built-in plugin unavailable')
              : t('Built-in fallback active')}
          </Badge>
        </AvailabilityRow>
      ))}
    </AvailabilityNotice>
  );
};
