import { motion } from 'framer-motion';
import React, { useMemo } from 'react';
import { LeftAppMenu } from './LeftAppMenu';
import { RightSystemStatus } from './RightSystemStatus';
import { useMacOSSettings } from '../../hooks/useMacOSSettings';
import { useTaskbarInfo } from '../../../../apis/taskbar';
import { MenuBarContent, MenuBarSection, MenuBarShell } from './MenuBarLayout';

export const MenuBar = () => {
  const { menuBarPosition } = useMacOSSettings();
  const [{ data: taskBar }] = useTaskbarInfo();

  const taskbarInsets = useMemo(() => {
    if (!taskBar) {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }

    if (taskBar.edge === 'bottom') {
      return { top: 0, right: 0, bottom: taskBar.heightPx, left: 0 };
    }

    if (taskBar.edge === 'top') {
      return { top: taskBar.heightPx, right: 0, bottom: 0, left: 0 };
    }

    if (taskBar.edge === 'left') {
      return { top: 0, right: 0, bottom: 0, left: taskBar.heightPx };
    }

    return { top: 0, right: taskBar.heightPx, bottom: 0, left: 0 };
  }, [taskBar]);

  const menuBarMotion = useMemo(
    () => ({
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      exit: { opacity: 0 },
      transition: { duration: 0.25, ease: 'easeOut' as const },
    }),
    [],
  );

  return (
    <motion.div
      initial={menuBarMotion.initial}
      animate={menuBarMotion.animate}
      exit={menuBarMotion.exit}
      transition={menuBarMotion.transition}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      <MenuBarShell
        $position={menuBarPosition}
        $taskbarInsets={taskbarInsets}
        data-menu-bar-popup-container="true"
      >
        <MenuBarContent
          $position={menuBarPosition}
          $taskbarInsets={taskbarInsets}
          data-menu-bar-content="true"
        >
          <MenuBarSection $position={menuBarPosition}>
            <LeftAppMenu menuBarPosition={menuBarPosition} />
          </MenuBarSection>
          <MenuBarSection $position={menuBarPosition} data-menu-bar-right-section="true">
            <RightSystemStatus menuBarPosition={menuBarPosition} />
          </MenuBarSection>
        </MenuBarContent>
      </MenuBarShell>
    </motion.div>
  );
};
