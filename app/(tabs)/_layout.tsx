import { Tabs } from 'expo-router';
import { FolderOpen, Sparkles, Wrench, Settings } from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import { useBreakpoint } from '@/hooks/useBreakpoint';

/**
 * Responsive navigation (Audit v3):
 * - Phones portrait (< 1024px): bottom tab bar
 * - Phones landscape (short height < 520px, < 1024px): compact 44px beside-icon bottom bar
 * - Tablet landscape, laptops & desktops (>= 1024px): clean fixed-width left sidebar
 */
export default function TabLayout() {
  const { isSidebarLayout, isCompactLandscape } = useBreakpoint();
  const useHorizontalLabels = isSidebarLayout || isCompactLandscape;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarPosition: isSidebarLayout ? 'left' : 'bottom',
        tabBarVariant: 'uikit',
        tabBarLabelPosition: useHorizontalLabels ? 'beside-icon' : 'below-icon',
        tabBarActiveTintColor: IDE.primary,
        tabBarInactiveTintColor: IDE.muted,
        tabBarActiveBackgroundColor: isSidebarLayout ? IDE.surfaceHover : undefined,
        tabBarStyle: isSidebarLayout
          ? {
              backgroundColor: IDE.surface,
              borderRightColor: IDE.border,
              borderRightWidth: 1,
              borderTopWidth: 0,
              width: 224,
              minWidth: 224,
              maxWidth: 224,
              paddingTop: 14,
              paddingHorizontal: 8,
            }
          : isCompactLandscape
            ? {
                backgroundColor: IDE.surface,
                borderTopColor: IDE.border,
                borderTopWidth: 1,
                height: 44,
                paddingVertical: 0,
              }
            : {
                backgroundColor: IDE.surface,
                borderTopColor: IDE.border,
                borderTopWidth: 1,
              },
        tabBarItemStyle: isSidebarLayout
          ? {
              borderRadius: 10,
              marginHorizontal: 4,
              marginVertical: 2,
              minHeight: 44,
              paddingHorizontal: 10,
            }
          : isCompactLandscape
            ? {
                minHeight: 40,
                paddingVertical: 2,
              }
            : undefined,
        tabBarLabelStyle: {
          fontSize: isSidebarLayout ? 13 : isCompactLandscape ? 12 : 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="(home)"
        options={{
          title: 'Projects',
          tabBarAccessibilityLabel: 'Projects',
          tabBarIcon: ({ color, size }) => <FolderOpen size={size - 2} color={color} />,
        }}
      />
      <Tabs.Screen
        name="chat"
        options={{
          title: 'AI Chat',
          tabBarAccessibilityLabel: 'AI Chat',
          tabBarIcon: ({ color, size }) => <Sparkles size={size - 2} color={color} />,
        }}
      />
      <Tabs.Screen
        name="tools"
        options={{
          title: 'Tools',
          tabBarAccessibilityLabel: 'Tools and Synapse Graph',
          tabBarIcon: ({ color, size }) => <Wrench size={size - 2} color={color} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarAccessibilityLabel: 'Settings',
          tabBarIcon: ({ color, size }) => <Settings size={size - 2} color={color} />,
        }}
      />
    </Tabs>
  );
}
