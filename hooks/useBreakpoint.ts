import { useWindowDimensions } from 'react-native';
import {
  type BreakpointName,
  getBreakpoint,
  getContentMaxWidth,
  getGridColumns,
  getPagePadding,
  isCompactHeightLandscape,
  isLandscapeViewport,
  shouldUseSidebar,
  shouldUseTwoColumnLayout,
} from '@/constants/theme';

export interface BreakpointInfo {
  width: number;
  height: number;
  breakpoint: BreakpointName;
  isCompact: boolean;
  isSidebarLayout: boolean;
  isLandscape: boolean;
  isCompactHeight: boolean;
  isCompactLandscape: boolean;
  isTwoColumnLayout: boolean;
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
  const isLandscape = isLandscapeViewport(width, height);
  const isCompactHeight = Number.isFinite(height) && height > 0 && height < 520;
  const isCompactLandscape = isCompactHeightLandscape(width, height);
  return {
    width,
    height,
    breakpoint,
    isCompact: breakpoint === 'compact',
    isSidebarLayout: shouldUseSidebar(width),
    isLandscape,
    isCompactHeight,
    isCompactLandscape,
    isTwoColumnLayout: shouldUseTwoColumnLayout(width),
    contentMaxWidth: getContentMaxWidth(width),
    gridColumns: getGridColumns(width),
    pagePadding: isCompactLandscape ? 16 : getPagePadding(width),
  };
}

export default useBreakpoint;
