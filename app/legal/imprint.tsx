import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { ArrowLeft, Building2, Mail, ShieldAlert } from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import { PRODUCT_NAME, SUPPORT_EMAIL } from '@/constants/branding';

export default function ImprintScreen() {
  const router = useRouter();

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Head>
        <title>Imprint · {PRODUCT_NAME}</title>
        <meta name="description" content="Legal notice and operator information for EZdev." />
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
        <Building2 size={24} color={IDE.primary} />
        <Text style={styles.title}>Imprint (Legal Notice)</Text>
      </View>

      <View style={styles.noticeBox}>
        <ShieldAlert size={16} color={IDE.warning} />
        <Text style={styles.noticeText}>
          Template notice: Replace all bracketed placeholders below with the verified operator details before public commercial publication (e.g. § 5 DDG / German & EU statutory requirements).
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Service Operator</Text>
        <Text style={styles.body}>[OPERATOR NAME / LEGAL ENTITY]</Text>
        <Text style={styles.body}>[STREET ADDRESS &amp; HOUSE NUMBER]</Text>
        <Text style={styles.body}>[POSTAL CODE, CITY, COUNTRY]</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Contact</Text>
        <View style={styles.row}>
          <Mail size={14} color={IDE.primary} />
          <Text style={styles.body}>Email: {SUPPORT_EMAIL} (or [CONTACT EMAIL])</Text>
        </View>
        <Text style={styles.body}>Phone: [OPTIONAL PHONE NUMBER]</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Responsible for Editorial Content</Text>
        <Text style={styles.body}>[RESPONSIBLE PERSON NAME]</Text>
        <Text style={styles.body}>[ADDRESS AS ABOVE]</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Liability &amp; Open-Source Notice</Text>
        <Text style={styles.body}>
          {PRODUCT_NAME} is provided as an AI-assisted software workspace. External links and third-party AI APIs remain the responsibility of their respective providers.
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
