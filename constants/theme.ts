/**
 * EZdev Design Foundation (Audit v3)
 *
 * Single source of truth for responsive layout decisions and design tokens.
 * Everything in this file is pure (no React Native imports) so it can be
 * unit-tested in Node by scripts/test-runner.js.
 *
 * Existing screens keep using constants/colors.ts. New and refactored UI
 * should import from here so the redesign can be rolled out screen by screen
 * without breaking anything.
 */

import { IDE } from './colors';

export const BRAND = {
  /** Brand Brain primary (EZdev green). Also used as PWA theme-color. */
  primary: '#10B981',
  /** Brand Brain secondary (action blue). Currently the app-wide IDE.primary. */
  secondary: '#3B82F6',
  /** Brand Brain accent (syntax purple). */
  accent: '#C792EA',
} as const;

export const COLORS = {
  ...IDE,
  brand: BRAND.primary,
  brandAccent: BRAND.accent,
  focusRing: BRAND.secondary,
  overlay: 'rgba(2, 6, 23, 0.72)',
} as const;

/** 4px base grid. */
export const SPACE = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const RADIUS = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  pill: 999,
} as const;

export const FONT_SIZE = {
  caption: 11,
  small: 12,
  body: 14,
  bodyLarge: 16,
  title: 20,
  headline: 26,
  display: 34,
} as const;

/** WCAG 2.5.5 / Apple HIG minimum interactive target. */
export const MIN_TOUCH_TARGET = 44;

export type BreakpointName = 'compact' | 'medium' | 'expanded' | 'wide';

/**
 * compact  : phones (portrait)               0 - 599
 * medium   : large phones landscape, tablets 600 - 1023
 * expanded : tablet landscape, laptops      1024 - 1439
 * wide     : desktop monitors               1440+
 */
export const BREAKPOINTS: Record<BreakpointName, number> = {
  compact: 0,
  medium: 600,
  expanded: 1024,
  wide: 1440,
};

export function getBreakpoint(width: number): BreakpointName {
  const w = Number.isFinite(width) && width > 0 ? width : 0;
  if (w >= BREAKPOINTS.wide) return 'wide';
  if (w >= BREAKPOINTS.expanded) return 'expanded';
  if (w >= BREAKPOINTS.medium) return 'medium';
  return 'compact';
}

/** Sidebar navigation replaces bottom tabs from 1024px upwards. */
export function shouldUseSidebar(width: number): boolean {
  const bp = getBreakpoint(width);
  return bp === 'expanded' || bp === 'wide';
}

/** Readable content width per breakpoint (null = full width). */
export function getContentMaxWidth(width: number): number | null {
  switch (getBreakpoint(width)) {
    case 'compact':
      return null;
    case 'medium':
      return 720;
    case 'expanded':
      return 960;
    case 'wide':
      return 1200;
  }
}

/** Columns for card grids (projects, tools, providers). */
export function getGridColumns(width: number): number {
  switch (getBreakpoint(width)) {
    case 'compact':
      return 1;
    case 'medium':
      return 2;
    case 'expanded':
      return 3;
    case 'wide':
      return 4;
  }
}

/** Horizontal page padding per breakpoint. */
export function getPagePadding(width: number): number {
  switch (getBreakpoint(width)) {
    case 'compact':
      return SPACE.lg;
    case 'medium':
      return SPACE.xl;
    default:
      return SPACE.xxl;
  }
}

/** True when viewport is wider than tall (landscape / Querformat). */
export function isLandscapeViewport(width: number, height: number): boolean {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 && width > height;
}

/** True on phones or compact windows held in landscape (short vertical height < 520px). */
export function isCompactHeightLandscape(width: number, height: number): boolean {
  return isLandscapeViewport(width, height) && height < 520;
}

/** True on tablets, landscape phones (>= 768px), laptops, and desktops where 2-column layouts shine. */
export function shouldUseTwoColumnLayout(width: number): boolean {
  return Number.isFinite(width) && width >= 768;
}
