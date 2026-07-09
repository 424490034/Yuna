import { SoftwareOptions } from '.';
import { cleanSoftwareName } from './cleanSoftwareName';

/**
 * 检查名称是否匹配
 */
export function isNameMatch(
  actualName: string,
  searchName: string,
  options: SoftwareOptions,
): boolean {
  const { exactMatch = false, caseSensitive = false } = options;
  const cleanActual = cleanSoftwareName(actualName);
  const cleanSearch = cleanSoftwareName(searchName);

  const actual = caseSensitive ? cleanActual : cleanActual.toLowerCase();
  const search = caseSensitive ? cleanSearch : cleanSearch.toLowerCase();

  if (exactMatch) {
    return actual === search;
  } else {
    return (
      actual.includes(search) ||
      (search.length > 1 && actual.includes(search)) ||
      (/[\u4e00-\u9fff]/.test(search) && actual.includes(search))
    );
  }
}
