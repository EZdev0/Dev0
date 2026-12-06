import { Tabs } from 'expo-router';
import { FolderOpen, Sparkles, Wrench, Settings } from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import { useBreakpoint } from '@/hooks/useBreakpoint';

/**
 * Responsive navigation (Audit v3):
 * - Phones & small tablets (< 1024px): bottom tab bar (unchanged behaviour)
 * - Tablet landscape, laptops & desktops (>= 1024px): left sidebar with labels beside icons
 */
export default function TabLayout() {
  const { isSidebarLayout } = useBreakpoint();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarPosition: isSidebarLayout ? 'left' : 'bottom',
        tabBarVariant: isSidebarLayout ? 'material' : 'uikit',
        tabBarLabelPosition: isSidebarLayout ? 'beside-icon' : 'below-icon',
        tabBarActiveTintColor: IDE.primary,
        tabBarInactiveTintColor: IDE.muted,
        tabBarActiveBackgroundColor: isSidebarLayout ? IDE.surfaceHover : undefined,
        tabBarStyle: isSidebarLayout
          ? {
              backgroundColor: IDE.surface,
              borderRightColor: IDE.border,
              borderRightWidth: 1,
              borderTopWidth: 0,
              minWidth: 220,
              paddingTop: 12,
            }
          : {
              backgroundColor: IDE.surface,
              borderTopColor: IDE.border,
              borderTopWidth: 1,
            },
        tabBarItemStyle: isSidebarLayout
          ? { borderRadius: 10, marginHorizontal: 8, marginVertical: 2, minHeight: 44 }
          : undefined,
        tabBarLabelStyle: {
          fontSize: isSidebarLayout ? 13 : 11,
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
