/* eslint-disable @typescript-eslint/no-explicit-any */

export type BasicsTabType<T> = {
  label: string;
  value: T;
};

declare global {
  interface Window {
    android: {
      onClose?: () => void;
    };
    onstart: NodeJS.Timeout | undefined;
    BatteryManager: any;
    dycalendar: any;
  }
}
