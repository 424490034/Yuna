import { useCallback, useMemo, useState } from 'react';
import { SortableItem, SortableKeys } from '../consts/sortable';
import { PriorityStatusKeys } from '../consts/sortableStatus';

const Cards: SortableItem[] = [
  { id: '1', compName: '组件1', priorityStatus: PriorityStatusKeys.Max },
  { id: '2', compName: '组件2', priorityStatus: PriorityStatusKeys.Higher },
  { id: '3', compName: '组件3', priorityStatus: PriorityStatusKeys.Normal },
  { id: '4', compName: '组件4', priorityStatus: PriorityStatusKeys.Lower },
  { id: '5', compName: '组件5', priorityStatus: PriorityStatusKeys.Min },
  { id: '6', compName: '组件6', priorityStatus: PriorityStatusKeys.Max },
  { id: '7', compName: '组件7', priorityStatus: PriorityStatusKeys.Max },
  { id: '8', compName: '组件8', priorityStatus: PriorityStatusKeys.Max },
  { id: '9', compName: '组件9', priorityStatus: PriorityStatusKeys.Max },
];

export const useSortableState = (): [
  Record<SortableKeys, SortableItem[]>,
  (sortKey: SortableKeys, list: SortableItem[]) => void
] => {
  const [waitDesignList, setWaitDesignList] = useState<SortableItem[]>(Cards);

  const [analyseList, setAnalyseList] = useState<SortableItem[]>([]);
  const [waitDevelopList, setWaitDevelopList] = useState<SortableItem[]>([]);
  const [developList, setDevelopList] = useState<SortableItem[]>([]);
  const [waitTestList, setWaitTestList] = useState<SortableItem[]>([]);
  const [testList, setTestList] = useState<SortableItem[]>([]);
  const [waitReceivingList, setWaitReceivingList] = useState<SortableItem[]>(
    []
  );
  const [receivingList, setReceivingList] = useState<SortableItem[]>([]);

  const handleUpdateSortableList = useCallback(
    (sortKey: SortableKeys, list: SortableItem[]) => {
      const updateFunc = {
        [SortableKeys.WaitDesign]: setWaitDesignList,
        [SortableKeys.Analyse]: setAnalyseList,
        [SortableKeys.WaitDevelop]: setWaitDevelopList,
        [SortableKeys.Develop]: setDevelopList,
        [SortableKeys.WaitTest]: setWaitTestList,
        [SortableKeys.Test]: setTestList,
        [SortableKeys.WaitReceiving]: setWaitReceivingList,
        [SortableKeys.Receiving]: setReceivingList,
      }[sortKey];

      updateFunc?.(list);
    },
    []
  );

  const list = useMemo(() => {
    return {
      [SortableKeys.WaitDesign]: waitDesignList,
      [SortableKeys.Analyse]: analyseList,
      [SortableKeys.WaitDevelop]: waitDevelopList,
      [SortableKeys.Develop]: developList,
      [SortableKeys.WaitTest]: waitTestList,
      [SortableKeys.Test]: testList,
      [SortableKeys.WaitReceiving]: waitReceivingList,
      [SortableKeys.Receiving]: receivingList,
    };
  }, [
    analyseList,
    developList,
    receivingList,
    testList,
    waitDesignList,
    waitDevelopList,
    waitReceivingList,
    waitTestList,
  ]);

  return [list, handleUpdateSortableList];
};
