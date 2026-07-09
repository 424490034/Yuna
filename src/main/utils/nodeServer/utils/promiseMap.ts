type ArrayMapProps<T, C> = {
  list: T[];
  callback: (item: T, index: number) => Promise<C>;
};

export async function ArrayMap<T, C>({ list, callback }: ArrayMapProps<T, C>) {
  return await Promise.all(list.map(callback));
}
