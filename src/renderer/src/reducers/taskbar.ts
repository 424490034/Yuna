/* eslint-disable @typescript-eslint/no-explicit-any */
import { taskApps, AllApps } from '../utils/afApps';

export type TaskbarState = {
  apps: AllApps[];
  prev: boolean;
  prevApp: string;
  prevPos: number;
  align: string;
  search: boolean;
  widgets: boolean;
  audio: number;
};

const defState: TaskbarState = {
  apps: taskApps,
  prev: false,
  prevApp: '',
  prevPos: 0,
  align: 'center',
  search: true,
  widgets: true,
  audio: 3,
};

export enum TaskbarEnum {
  TaskAdd = 'TASKADD',
  TaskRem = 'TASKREM',
  TaskCen = 'TASKCEN',
  TaskLef = 'TASKLEF',
  TaskTog = 'TASKTOG',
  TaskShow = 'TASKPSHOW',
  TaskPhide = 'TASKPHIDE',
  TaskSrch = 'TASKSRCH',
  TaskWidg = 'TASKWIDG',
  TaskAudo = 'TASKAUDO',
}

export type TaskbarAction = {
  type: TaskbarEnum;
  payload: any;
};

const taskReducer = (state = defState, action: TaskbarAction) => {
  switch (action.type) {
    case 'TASKADD':
      return state;
    case 'TASKREM':
      return state;
    case 'TASKCEN':
      return {
        ...state,
        align: 'center',
      };
    case 'TASKLEF':
      return {
        ...state,
        align: 'left',
      };
    case 'TASKTOG':
      return {
        ...state,
        align: state.align == 'left' ? 'center' : 'left',
      };
    case 'TASKPSHOW':
      return {
        ...state,
        prev: true,
        prevApp: (action.payload && action.payload.app) || 'store',
        prevPos: (action.payload && action.payload.pos) || 50,
      };
    case 'TASKPHIDE':
      return {
        ...state,
        prev: false,
      };
    case 'TASKSRCH':
      return {
        ...state,
        search: action.payload == 'true',
      };
    case 'TASKWIDG':
      return {
        ...state,
        widgets: action.payload == 'true',
      };
    case 'TASKAUDO':
      return {
        ...state,
        audio: action.payload,
      };
    default:
      return state;
  }
};

export default taskReducer;
