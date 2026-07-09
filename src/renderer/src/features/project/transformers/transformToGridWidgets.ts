import RGL from 'react-grid-layout';
import { WidgetListData, WidgetType } from '../components/GridLayout/consts';
import { GridWidget } from '../components/GridLayout/GridLayout';

export const transformToGridWidgets = (
  layouts: RGL.Layout[],
  widgets: GridWidget[]
) => {
  return layouts.map((layout) => {
    const targetWidget = widgets.find((widget) => widget.i === layout.i);

    const { x, y, w, h, i } = layout;

    if (targetWidget) {
      return { ...targetWidget, x, y, w, h };
    }

    return {
      i,
      type: layout.i as WidgetType,
      widgetContentType:
        WidgetListData[layout.i as WidgetType].widgetContentType,
      x,
      y,
      w,
      h,
      title: WidgetListData[layout.i as WidgetType].title,
    };
  });
};
