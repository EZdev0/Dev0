import { useWindowDimensions } from 'react-native';
import {
  type BreakpointName,
  getBreakpoint,
  getContentMaxWidth,
  getGridColumns,
  getPagePadding,
  shouldUseSidebar,
} from '@/constants/theme';

export interface BreakpointInfo {
  width: number;
  height: number;
  breakpoint: BreakpointName;
  isCompact: boolean;
  isSidebarLayout: boolean;
  contentMaxWidth: number | null;
  gridColumns: number;
  pagePadding: number;
}

/**
 * Responsive layout hook for phones, tablets, laptops and desktops.
 * Re-renders automatically on resize / rotation (useWindowDimensions).
 */
export function useBreakpoint(): BreakpointInfo {
  const { width, height } = useWindowDimensions();
  const breakpoint = getBreakpoint(width);
  return {
    width,
    height,
    breakpoint,
    isCompact: breakpoint === 'compact',
    isSidebarLayout: shouldUseSidebar(width),
    contentMaxWidth: getContentMaxWidth(width),
    gridColumns: getGridColumns(width),
    pagePadding: getPagePadding(width),
  };
}

export default useBreakpoint;
