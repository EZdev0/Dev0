import * as fs from 'fs';
import * as path from 'path';
import {
  BREAKPOINTS,
  BRAND,
  MIN_TOUCH_TARGET,
  getBreakpoint,
  getContentMaxWidth,
  getGridColumns,
  getPagePadding,
  shouldUseSidebar,
} from '@/constants/theme';

const ROOT = path.resolve(__dirname, '..', '..');

describe('EZdev Audit v3: Responsive UI Foundation', () => {
  it('maps real device widths to the correct breakpoint', () => {
    expect(getBreakpoint(320)).toBe('compact');
    expect(getBreakpoint(375)).toBe('compact');
    expect(getBreakpoint(430)).toBe('compact');
    expect(getBreakpoint(768)).toBe('medium');
    expect(getBreakpoint(1024)).toBe('expanded');
    expect(getBreakpoint(1366)).toBe('expanded');
    expect(getBreakpoint(1440)).toBe('wide');
    expect(getBreakpoint(2560)).toBe('wide');
  });

  it('handles invalid widths safely', () => {
    expect(getBreakpoint(0)).toBe('compact');
    expect(getBreakpoint(-50)).toBe('compact');
    expect(getBreakpoint(Number.NaN)).toBe('compact');
  });

  it('uses the sidebar only from 1024px upwards', () => {
    expect(shouldUseSidebar(390)).toBe(false);
    expect(shouldUseSidebar(1023)).toBe(false);
    expect(shouldUseSidebar(1024)).toBe(true);
    expect(shouldUseSidebar(1920)).toBe(true);
  });

  it('returns growing grid columns and content widths', () => {
    expect(getGridColumns(375)).toBe(1);
    expect(getGridColumns(768)).toBe(2);
    expect(getGridColumns(1280)).toBe(3);
    expect(getGridColumns(1600)).toBe(4);
    expect(getContentMaxWidth(375)).toBe(null);
    expect(getContentMaxWidth(1600)).toBe(1200);
    expect(getPagePadding(375)).toBeLessThan(getPagePadding(1600));
  });

  it('keeps breakpoints ascending and touch target accessible', () => {
    expect(BREAKPOINTS.medium).toBeGreaterThan(BREAKPOINTS.compact);
    expect(BREAKPOINTS.expanded).toBeGreaterThan(BREAKPOINTS.medium);
    expect(BREAKPOINTS.wide).toBeGreaterThan(BREAKPOINTS.expanded);
    expect(MIN_TOUCH_TARGET).toBeGreaterThanOrEqual(44);
  });

  it('keeps the brand primary in sync with the PWA theme-color', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'manifest.json'), 'utf8'));
    expect(manifest.theme_color).toBe(BRAND.primary);
  });
});

describe('EZdev Audit v3: CI Gate Regression', () => {
  it('does not allow failing typecheck or tests to pass CI silently', () => {
    const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'lint.yml'), 'utf8');
    expect(workflow).not.toContain('continue-on-error: true');
    expect(workflow).toContain('npm run typecheck');
    expect(workflow).toContain('npm test');
  });

  it('renders the tab bar as a sidebar on wide screens', () => {
    const layout = fs.readFileSync(path.join(ROOT, 'app', '(tabs)', '_layout.tsx'), 'utf8');
    expect(layout).toContain('useBreakpoint');
    expect(layout).toContain("tabBarPosition: isSidebarLayout ? 'left' : 'bottom'");
  });
});
