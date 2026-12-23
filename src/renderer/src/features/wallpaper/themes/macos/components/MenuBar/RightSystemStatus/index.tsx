import React from 'react';
import { useContextMenu } from '../../../providers';
import { ControlCenterPopup } from './ControlCenterPopup';
import { ThemeToggle } from './ThemeToggle';
import { WallpaperSwitchPopup } from './WallpaperSwitchPopup';
import { CalendarPopup } from './CalendarPopup';
import { ExecApprovalPopup } from './ExecApprovalPopup';
import { Battery } from './Battery';
import { PerformanceMonitor } from './PerformanceMonitor';
import { RecordingPopup } from './RecordingPopup';
import { OpenClawStatus } from './OpenClawStatus';
import { LocalLlmQuick } from './LocalLlmQuick';
import {
  MenuBarPosition,
  isMenuBarVerticalPosition,
} from '../../../consts/menuBar';

type RightSystemStatusProps = {
  menuBarPosition: MenuBarPosition;
};

export const RightSystemStatus: React.FC<RightSystemStatusProps> = ({
  menuBarPosition,
}) => {
  const { macOSPerformanceMonitorEnabled } = useContextMenu();
  const isVertical = isMenuBarVerticalPosition(menuBarPosition);

  return (
    <Container $vertical={isVertical}>
      {macOSPerformanceMonitorEnabled && <PerformanceMonitor />}

      <Group $vertical={isVertical}>
        <OpenClawStatus />
        <LocalLlmQuick />
        <Battery />
        <RecordingPopup />
      </Group>

      <ExecApprovalPopup />
      <WallpaperSwitchPopup />
      <ThemeToggle />
      <ControlCenterPopup />
      <CalendarPopup />
    </Container>
  );
};

const Container = React.memo(function Container({
  $vertical,
  children,
}: React.PropsWithChildren<{ $vertical: boolean }>) {
  return (
    <div
      className={
        $vertical
          ? 'flex h-full w-full flex-col items-center justify-between gap-2 relative z-50'
          : 'flex items-center space-x-3 h-full relative z-50'
      }
    >
      {children}
    </div>
  );
});

const Group = React.memo(function Group({
  $vertical,
  children,
}: React.PropsWithChildren<{ $vertical: boolean }>) {
  return (
    <div
      className={
        $vertical
          ? 'flex w-full flex-col items-center gap-2'
          : 'flex items-center space-x-1 h-full'
      }
    >
      {children}
    </div>
  );
});
