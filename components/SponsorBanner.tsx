import React, { useState, useEffect } from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet, Platform, Linking, ScrollView } from 'react-native';
import { WebView } from 'react-native-webview';
import { Heart, X, ExternalLink } from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import { useApp } from '@/providers/AppProvider';

const SPONSOR_URL = 'https://github.com/sponsors/EZdev0';
const SPONSOR_BUTTON_URL = 'https://github.com/sponsors/EZdev0/button';

function SponsorButtonEmbed() {
  if (Platform.OS === 'web') {
    return (
      <TouchableOpacity
        style={styles.webSponsorBtn}
        onPress={() => {
          Linking.openURL(SPONSOR_URL).catch(() => {});
        }}
        activeOpacity={0.75}
        accessibilityRole="link"
        accessibilityLabel="Support EZdev on GitHub Sponsors"
      >
        <Heart size={15} color="#db61a2" />
        <Text style={styles.webSponsorBtnText}>Sponsor</Text>
        <ExternalLink size={12} color={IDE.muted} />
      </TouchableOpacity>
    );
  }

  return (
    <View style={{ height: 36, width: 120, overflow: 'hidden', borderRadius: 8 }}>
      <WebView
        source={{ uri: SPONSOR_BUTTON_URL }}
        style={{ height: 36, width: 120, backgroundColor: 'transparent' }}
        scrollEnabled={false}
      />
    </View>
  );
}

export default function SponsorBanner({ style }: { style?: any }) {
  const { settings, updateSettings } = useApp();

  if (settings?.hideSponsor) {
    return null;
  }

  return (
    <View style={[styles.bannerCard, style]}>
      <View style={styles.bannerHeaderRow}>
        <View style={styles.bannerHeader}>
          <Heart size={16} color={IDE.primary} />
          <Text style={styles.bannerTitle}>Support EZdev</Text>
        </View>
        <TouchableOpacity
          style={styles.dismissBtn}
          onPress={() => updateSettings({ hideSponsor: true })}
          accessibilityRole="button"
          accessibilityLabel="Dismiss support banner"
          activeOpacity={0.75}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <X size={16} color={IDE.muted} />
        </TouchableOpacity>
      </View>
      <Text style={styles.bannerBody}>
        A little support goes a long way. Explore our sponsor program or reach out at
        EZdev-info@proton.me with feedback and ideas.
      </Text>
      <SponsorButtonEmbed />
    </View>
  );
}

export function SponsorOverlay() {
  const { showSponsorModal, closeSponsorModal } = useApp();
  const [countdown, setCountdown] = useState(5);

  useEffect(() => {
    if (showSponsorModal) {
      setCountdown(5);
      const interval = setInterval(() => {
        setCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [showSponsorModal]);

  return (
    <Modal visible={showSponsorModal} transparent animationType="fade" onRequestClose={() => { if (countdown === 0) closeSponsorModal(); }}>
      <View style={styles.overlay}>
        <View style={styles.container}>
          <TouchableOpacity
            style={[styles.closeButton, countdown > 0 && { opacity: 0.6 }]}
            onPress={() => {
              if (countdown === 0) closeSponsorModal();
            }}
            activeOpacity={0.7}
            disabled={countdown > 0}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Close sponsor dialog"
          >
            {countdown > 0 ? (
              <Text style={styles.countdownText}>In {countdown}s</Text>
            ) : (
              <X size={20} color={IDE.muted} />
            )}
          </TouchableOpacity>
          <ScrollView contentContainerStyle={styles.modalScrollContent} showsVerticalScrollIndicator={false}>
            <View style={styles.header}>
              <Heart size={24} color={IDE.primary} />
              <Text style={styles.title}>Support EZdev</Text>
            </View>
            <Text style={styles.bodyText}>
              We invest significant time and care into building EZdev. To keep the workspace free and
              open-source, we rely on community support.
            </Text>
            <Text style={styles.bodyText}>
              Every contribution helps cover infrastructure costs and expand multi-provider support.
              Visit our sponsor page or share feedback at EZdev-info@proton.me.
            </Text>
            <Text style={styles.bodyTextSmall}>
              You can disable this popup at any time in Settings.
            </Text>
            <View style={styles.buttonContainer}>
              <SponsorButtonEmbed />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bannerCard: {
    marginVertical: 12,
    padding: 16,
    backgroundColor: IDE.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: IDE.border,
    gap: 10,
  },
  bannerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dismissBtn: {
    minWidth: 40,
    minHeight: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  bannerTitle: {
    color: IDE.text,
    fontWeight: '700',
    fontSize: 15,
  },
  bannerBody: {
    color: IDE.textSecondary,
    fontSize: 13,
    lineHeight: 20,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  container: {
    backgroundColor: IDE.surface,
    borderRadius: 16,
    padding: 20,
    width: '100%',
    maxWidth: 420,
    maxHeight: '88%',
    borderWidth: 1,
    borderColor: IDE.border,
    position: 'relative',
  },
  modalScrollContent: {
    paddingTop: 8,
  },
  closeButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    zIndex: 10,
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  countdownText: {
    color: IDE.muted,
    fontSize: 12,
    fontWeight: '700',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
    paddingRight: 52,
  },
  title: {
    color: IDE.text,
    fontSize: 20,
    fontWeight: '700',
  },
  bodyText: {
    color: IDE.textSecondary,
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 14,
  },
  bodyTextSmall: {
    color: IDE.muted,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 20,
  },
  buttonContainer: {
    minHeight: 44,
    alignSelf: 'center',
  },
  webSponsorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    minHeight: 44,
    alignSelf: 'flex-start',
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 10,
  },
  webSponsorBtnText: {
    color: IDE.text,
    fontSize: 14,
    fontWeight: '600',
  },
});
