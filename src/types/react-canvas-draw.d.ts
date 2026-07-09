declare module '@win11react/react-canvas-draw' {
  import { Component } from 'react';

  interface CanvasDrawProps {
    onChange?: () => void;
    loadTimeOffset?: number;
    lazyRadius?: number;
    brushRadius?: number;
    brushColor?: string;
    catenaryColor?: string;
    gridColor?: string;
    backgroundColor?: string;
    hideGrid?: boolean;
    canvasWidth?: string | number;
    canvasHeight?: string | number;
    disabled?: boolean;
    imgSrc?: string;
    saveData?: string;
    immediateLoading?: boolean;
    hideInterface?: boolean;
    gridSizeX?: number;
    gridSizeY?: number;
    gridLineWidth?: number;
    hideGridX?: boolean;
    hideGridY?: boolean;
    enablePanAndZoom?: boolean;
    mouseZoomFactor?: number;
    zoomExtents?: {
      min: number;
      max: number;
    };
    clampLinesToDocument?: boolean;
    id?: string;
  }

  class CanvasDraw extends Component<CanvasDrawProps> {
    clear(): void;
    lazy: unknown;
    undo(): void;
    getSaveData(): string;
    loadSaveData(saveData: string, immediate?: boolean): void;
  }

  export default CanvasDraw;
}
