import { AnimatePresence, motion } from 'framer-motion';
import React, { useRef } from 'react';
import { SettingTwo } from '@icon-park/react';
import { IconPack } from '../../../../../../../../components/Icon';
import { ControlCenterPanel } from './components/ControlCenterPanel';
import { useControlCenterPopupState } from './hooks/useControlCenterPopupState';
import { useMacOSSettings } from '../../../../hooks/useMacOSSettings';
import { useMenuBarPopupLayout } from '../../useMenuBarPopupLayout';

export const ControlCenterPopup = () => {
  const { menuBarPosition } = useMacOSSettings();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popupLayout = useMenuBarPopupLayout(menuBarPosition, anchorRef);
  const { isOpen, toggle, close, panel } = useControlCenterPopupState();

  return (
    <div className="relative">
      <button
        ref={anchorRef}
        onClick={() => {
          popupLayout.updateAnchorRect();
          toggle();
        }}
        className="h-full flex items-center px-2 rounded transition-colors hover:bg-white/10"
        style={{ color: 'var(--theme-text-secondary)' }}
        onMouseEnter={(e) =>
          (e.currentTarget.style.color = 'var(--theme-text-primary)')
        }
        onMouseLeave={(e) =>
          (e.currentTarget.style.color = 'var(--theme-text-secondary)')
        }
      >
        <IconPack Comp={SettingTwo} size={16} />
      </button>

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
