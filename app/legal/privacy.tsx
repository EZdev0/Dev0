import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { ArrowLeft, Shield, ShieldAlert } from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import { PRODUCT_NAME, SUPPORT_EMAIL } from '@/constants/branding';
import { AI_PROVIDERS } from '@/types';

export default function PrivacyPolicyScreen() {
  const router = useRouter();
  const externalProviders = AI_PROVIDERS.filter((p) => p.id !== 'rork' && p.id !== 'ollama' && p.id !== 'lmstudio' && p.id !== 'custom')
    .map((p) => p.name.replace(/\s*★.*$/, '').trim());

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Head>
        <title>Privacy Policy · {PRODUCT_NAME}</title>
        <meta name="description" content="Privacy Policy detailing browser-local storage, optional Google sign-in, and AI provider data handling in EZdev." />
      </Head>

      <TouchableOpacity
        style={styles.backBtn}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/' as any))}
        accessibilityRole="button"
        accessibilityLabel="Go back"
        activeOpacity={0.75}
      >
        <ArrowLeft size={16} color={IDE.text} />
        <Text style={styles.backText}>Back to {PRODUCT_NAME}</Text>
      </TouchableOpacity>

      <View style={styles.header}>
        <Shield size={24} color={IDE.accent} />
        <Text style={styles.title}>Privacy Policy</Text>
      </View>

      <View style={styles.noticeBox}>
        <ShieldAlert size={16} color={IDE.warning} />
        <Text style={styles.noticeText}>
          Template notice: Fill in your verified Data Controller contact details ([OPERATOR NAME], [ADDRESS]) before commercial publication.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>1. Data Controller</Text>
        <Text style={styles.body}>
          Controller: [OPERATOR NAME], [STREET ADDRESS], [POSTAL CODE, CITY, COUNTRY]. Contact: {SUPPORT_EMAIL}.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>2. Browser-Local Storage (Guest Mode &amp; API Keys)</Text>
        <Text style={styles.body}>
          In Guest Mode, sandbox projects, chat history, Restore Points, and any personal API keys you enter are stored locally in your browser (IndexedDB / localStorage). You can remove saved API keys at any time in Settings or clear browser site data.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>3. Optional Google Sign-In (Firebase Authentication)</Text>
        <Text style={styles.body}>
          If you choose to sign in with Google, Firebase Authentication processes your account identifier and verified email address to enable synced workspace preferences and shared pool quota management.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>4. Prompts &amp; Third-Party AI Providers</Text>
        <Text style={styles.body}>
          When you send a prompt or attach project files, that content is transmitted to the AI provider you select (for example: EZdev Free AI proxy, local LM Studio / Ollama on your machine, or external providers you configure such as {externalProviders.join(', ')}). Sensitive files such as .env secrets and private keys are masked automatically before project reads are sent to models.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>5. Your Rights</Text>
        <Text style={styles.body}>
          Under applicable data protection laws (including GDPR where applicable), you have the right to access, rectify, export, or delete your personal data, and to withdraw consent at any time by contacting {SUPPORT_EMAIL}.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: IDE.bg },
  content: { padding: 20, maxWidth: 760, width: '100%', alignSelf: 'center', gap: 14, paddingBottom: 60 },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  backText: { fontSize: 13, fontWeight: '700', color: IDE.text },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  title: { fontSize: 22, fontWeight: '800', color: IDE.text },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: IDE.warning + '18',
    borderWidth: 1,
    borderColor: IDE.warning + '50',
    borderRadius: 12,
    padding: 12,
  },
  noticeText: { flex: 1, fontSize: 12, color: IDE.text, lineHeight: 18 },
  card: {
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 12,
    padding: 16,
    gap: 6,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: IDE.text, marginBottom: 2 },
  body: { fontSize: 13, color: IDE.textSecondary, lineHeight: 20 },
});
