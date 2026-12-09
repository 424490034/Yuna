import { AnimatePresence, motion } from 'framer-motion';
import React, { useRef } from 'react';
import { SettingTwo } from '@icon-park/react';
import { IconPack } from '../../../../../../../../components/Icon';
import { ControlCenterPanel } from './components/ControlCenterPanel';
import { useControlCenterPopupState } from './hooks/useControlCenterPopupState';
import { useMacOSSettings } from '../../../../hooks/useMacOSSettings';
import { useMenuBarPopupLayout } from '../../useMenuBarPopupLayout';
import { MenuBarPill } from '../../MenuBarPill';

export const ControlCenterPopup = () => {
  const { menuBarPosition } = useMacOSSettings();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popupLayout = useMenuBarPopupLayout(menuBarPosition, anchorRef);
  const { isOpen, toggle, close, panel } = useControlCenterPopupState();

  return (
    <div className="relative">
      <MenuBarPill
        anchorRef={anchorRef}
        active={isOpen}
        ariaLabel="控制中心"
        onClick={() => {
          popupLayout.updateAnchorRect();
          toggle();
        }}
      >
        <IconPack Comp={SettingTwo} size={16} />
      </MenuBarPill>

      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={popupLayout.overlayClassName}
              onClick={close}
            />

            <ControlCenterPanel panel={panel} popupLayout={popupLayout} />
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
