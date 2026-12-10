import { Stack } from 'expo-router';
import { IDE } from '@/constants/colors';
import { useBreakpoint } from '@/hooks/useBreakpoint';

export default function SettingsLayout() {
  const { isCompactLandscape } = useBreakpoint();
  return (
    <Stack screenOptions={{
      headerStyle: {
        backgroundColor: IDE.surface,
        ...(isCompactLandscape ? { height: 42 } : {}),
      },
      headerTitleStyle: isCompactLandscape ? { fontSize: 15, fontWeight: '700' } : undefined,
      headerTintColor: IDE.text,
      headerShadowVisible: false,
      contentStyle: { backgroundColor: IDE.bg },
    }}>
      <Stack.Screen name="index" options={{ title: 'Settings' }} />
    </Stack>
  );
}
