import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { ArrowLeft, FileText, ShieldAlert } from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import { PRODUCT_NAME, SUPPORT_EMAIL } from '@/constants/branding';

export default function TermsOfUseScreen() {
  const router = useRouter();

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Head>
        <title>Terms of Use · {PRODUCT_NAME}</title>
        <meta name="description" content="Terms of Use for the EZdev AI code workspace and sandbox environment." />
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
        <FileText size={24} color={IDE.primary} />
        <Text style={styles.title}>Terms of Use</Text>
      </View>

      <View style={styles.noticeBox}>
        <ShieldAlert size={16} color={IDE.warning} />
        <Text style={styles.noticeText}>
          Template notice: Review and customize jurisdiction and operator details ([OPERATOR NAME], [GOVERNING LAW]) prior to commercial deployment.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>1. Scope of Service</Text>
        <Text style={styles.body}>
          {PRODUCT_NAME} provides a browser-based AI software workspace including project sandboxes, the Synapse Code &amp; Memory Graph, and Dev0 Agent tools. Shared free AI capacity is provided on a best-effort basis within usage limits and may be rate-limited or paused to prevent abuse.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>2. Acceptable Use &amp; Responsibility for Code</Text>
        <Text style={styles.body}>
          You are solely responsible for reviewing, testing, and verifying all AI-generated code and changes before deploying them in production. Do not upload sensitive secrets, credentials, or unlawful material into shared workspaces.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>3. Third-Party API Keys &amp; Local Endpoints</Text>
        <Text style={styles.body}>
          When connecting your own API keys or local LM Studio / Ollama servers, usage fees, rate limits, and terms of those third-party providers apply directly between you and that provider.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>4. Warranty Disclaimer &amp; Contact</Text>
        <Text style={styles.body}>
          The workspace is provided &quot;as is&quot; without warranty of uninterrupted availability. For questions or notices, contact {SUPPORT_EMAIL}. Governing law: [GOVERNING LAW].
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
