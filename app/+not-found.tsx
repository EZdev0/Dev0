import React from 'react';
import { Link, Stack } from 'expo-router';
import Head from 'expo-router/head';
import { StyleSheet, Text, View, TouchableOpacity } from 'react-native';
import { AlertCircle, ArrowLeft } from 'lucide-react-native';
import { IDE } from '@/constants/colors';

export default function NotFoundScreen() {
  return (
    <>
      <Head>
        <title>Page Not Found · EZdev</title>
        <meta name="robots" content="noindex" />
      </Head>
      <Stack.Screen options={{ title: 'Page Not Found · EZdev' }} />
      <View style={styles.container}>
        <View style={styles.card}>
          <View style={styles.iconRow}>
            <AlertCircle size={22} color={IDE.warning} />
            <Text style={styles.codeLabel}>404</Text>
          </View>
          <Text style={styles.title}>Page not found</Text>
          <Text style={styles.subtitle}>
            The page you requested does not exist in EZdev or may have moved.
          </Text>
          <Link href="/" asChild>
            <TouchableOpacity
              style={styles.button}
              activeOpacity={0.8}
              accessibilityRole="link"
              accessibilityLabel="Back to Projects"
            >
              <ArrowLeft size={16} color="#FFFFFF" />
              <Text style={styles.buttonText}>Back to Projects</Text>
            </TouchableOpacity>
          </Link>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    backgroundColor: IDE.bg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 10,
    padding: 22,
    gap: 12,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  codeLabel: {
    fontSize: 13,
    fontWeight: '700',
    fontFamily: 'monospace',
    color: IDE.warning,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: IDE.text,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: IDE.textSecondary,
  },
  button: {
    marginTop: 6,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: IDE.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
