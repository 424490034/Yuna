import { GridWidget } from '../../../../../components/GridLayout/GridLayout';
import {
  WidgetContentType,
  WidgetListData,
  WidgetType,
} from '../../../../../components/GridLayout/consts';

export const BoardWidgets: GridWidget[] = [
  {
    i: '1', // 组件数组key
    type: WidgetType.EmptyWidget, // 窗口类型
    widgetContentType: WidgetContentType.InfoWidget, // 窗口组件类型
    x: 0,
    y: 0,
    w: 6,
    h: 2,
  },
  {
    i: '2',
    type: WidgetType.EmptyWidget,
    widgetContentType: WidgetContentType.EmptyWidget,
    x: 6,
    y: 0,
    w: 6,
    h: 2,
  },
  {
    i: '4',
    type: WidgetType.EmptyWidget,
    title: WidgetListData[WidgetType.DescWidget].title,
    widgetContentType: WidgetContentType.EmptyWidget,
    x: 0,
    y: 2,
    w: 4,
    h: 2,
  },
  {
    i: '5',
    type: WidgetType.EmptyWidget,
    title: WidgetListData[WidgetType.DescWidget].title,
    widgetContentType: WidgetContentType.EmptyWidget,
    x: 4,
    y: 2,
    w: 8,
    h: 2,
  },
  {
    i: '6',
    type: WidgetType.EmptyWidget,
    title: WidgetListData[WidgetType.DescWidget].title,
    widgetContentType: WidgetContentType.EmptyWidget,
    x: 0,
    y: 4,
    w: 6,
    h: 2,
  },
  {
    i: '7',
    type: WidgetType.EmptyWidget,
    title: WidgetListData[WidgetType.DescWidget].title,
    widgetContentType: WidgetContentType.EmptyWidget,
    x: 6,
    y: 4,
    w: 6,
    h: 2,
  },
];
