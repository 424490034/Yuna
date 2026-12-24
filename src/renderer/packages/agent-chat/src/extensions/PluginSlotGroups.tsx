/** 将多个官方槽位按稳定顺序挂到同一 IDE 表面。 */

import { Fragment, type ReactNode } from 'react';
import { PluginSlotOutlet, type PluginSlotOutletProps } from './PluginSlotOutlet';

export interface PluginSlotGroupProps extends Omit<PluginSlotOutletProps, 'slotId'> {
  readonly slotIds: readonly string[];
}

export function PluginSlotGroup({ slotIds, ...props }: PluginSlotGroupProps): ReactNode {
  return (
    <Fragment>
      {slotIds.map((slotId) => (
        <PluginSlotOutlet key={slotId} slotId={slotId} {...props} />
      ))}
    </Fragment>
  );
}
