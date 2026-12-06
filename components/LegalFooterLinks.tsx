import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { IDE } from '@/constants/colors';
import { APP_VERSION_LABEL } from '@/constants/branding';

export default function LegalFooterLinks({ showVersion = false }: { showVersion?: boolean }) {
  const router = useRouter();

  return (
    <View style={styles.container}>
      {showVersion && <Text style={styles.version}>{APP_VERSION_LABEL}</Text>}
      <View style={styles.linksRow}>
        <TouchableOpacity
          style={styles.linkBtn}
          onPress={() => router.push('/legal/imprint' as any)}
          accessibilityRole="link"
          accessibilityLabel="Imprint"
          activeOpacity={0.75}
        >
          <Text style={styles.linkText}>Imprint</Text>
        </TouchableOpacity>
        <Text style={styles.dot}>·</Text>
        <TouchableOpacity
          style={styles.linkBtn}
          onPress={() => router.push('/legal/privacy' as any)}
          accessibilityRole="link"
          accessibilityLabel="Privacy Policy"
          activeOpacity={0.75}
        >
          <Text style={styles.linkText}>Privacy Policy</Text>
        </TouchableOpacity>
        <Text style={styles.dot}>·</Text>
        <TouchableOpacity
          style={styles.linkBtn}
          onPress={() => router.push('/legal/terms' as any)}
          accessibilityRole="link"
          accessibilityLabel="Terms of Use"
          activeOpacity={0.75}
        >
          <Text style={styles.linkText}>Terms of Use</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    paddingTop: 14,
    paddingBottom: 10,
    marginTop: 16,
    alignItems: 'center',
    gap: 4,
  },
  version: {
    fontSize: 12,
    fontWeight: '700',
    color: IDE.muted,
  },
  linksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  linkBtn: {
    minHeight: 40,
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  linkText: {
    fontSize: 12,
    fontWeight: '600',
    color: IDE.textSecondary,
    textDecorationLine: 'underline',
  },
  dot: {
    fontSize: 12,
    color: IDE.muted,
  },
});
