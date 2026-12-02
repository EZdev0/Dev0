import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import {
  clearWafClearance,
  getWafClearanceMetadata,
  setWafClearanceForUrl,
  WafChallengeDescriptor,
} from '@/utils/waf-session';

interface WafChallengeModalProps {
  visible: boolean;
  challenge: WafChallengeDescriptor | null;
  onClose: () => void;
  /** Called after user completes verification (native WebView or Web clearance) to retry the blocked request. */
  onVerifiedRetry: (options?: {
    useDirectBrowser?: boolean;
    alternateBaseUrl?: string;
  }) => Promise<void> | void;
}

const NATIVE_COOKIE_POLL_SCRIPT = `
  (function() {
    var lastSent = '';
    function checkClearance() {
      try {
        var c = document.cookie || '';
        var hasClearance = /(acw_sc__v2|cf_clearance|aws-waf-token|__cf_bm|ddg)/i.test(c);
        var bodyText = (document.body && document.body.innerText) ? document.body.innerText.trim() : '';
        var looksLikeJson = bodyText.startsWith('{') || bodyText.startsWith('[');
        if ((hasClearance || looksLikeJson) && c && c !== lastSent) {
          lastSent = c;
          window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'waf_clearance',
            cookie: c,
            looksLikeJson: looksLikeJson
          }));
        }
      } catch (e) {}
    }
    checkClearance();
    setInterval(checkClearance, 1200);
  })();
  true;
`;

export default function WafChallengeModal({
  visible,
  challenge,
  onClose,
  onVerifiedRetry,
}: WafChallengeModalProps) {
  const [cookieInput, setCookieInput] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [webViewLoading, setWebViewLoading] = useState(true);
  const [showManualOnNative, setShowManualOnNative] = useState(false);

  const activeMeta = challenge ? getWafClearanceMetadata(challenge.targetUrl) : null;

  useEffect(() => {
    if (visible) {
      setCookieInput('');
      setStatusError(null);
      setStatusSuccess(null);
      setIsRetrying(false);
      setWebViewLoading(true);
      setShowManualOnNative(false);
    }
  }, [visible, challenge?.targetUrl]);

  if (!challenge) return null;

  const verificationUrl = challenge.origin || challenge.targetUrl;

  const handleApplyAndRetry = async () => {
    setStatusError(null);
    setStatusSuccess(null);

    if (cookieInput.trim()) {
      const saved = setWafClearanceForUrl(challenge.targetUrl, cookieInput, challenge.vendor);
      if (!saved.ok) {
        setStatusError(saved.error || 'Invalid clearance cookie format.');
        return;
      }
      setStatusSuccess(`Session clearance stored in memory for ${challenge.hostname} (30 min TTL).`);
    } else if (!activeMeta) {
      setStatusError(
        'Paste a clearance cookie (e.g. acw_sc__v2=... or cf_clearance=...) or try Direct Browser Retry.',
      );
      return;
    }

    setIsRetrying(true);
    try {
      await onVerifiedRetry();
      onClose();
    } catch (err: any) {
      setStatusError(err?.message || 'Retry failed. Ensure the verification challenge is complete.');
    } finally {
      setIsRetrying(false);
    }
  };

  const handleNativeWebViewMessage = async (event: any) => {
    try {
      const payload = JSON.parse(event?.nativeEvent?.data || '{}');
      if (payload?.type === 'waf_clearance' && typeof payload.cookie === 'string' && payload.cookie.trim()) {
        const saved = setWafClearanceForUrl(challenge.targetUrl, payload.cookie, challenge.vendor);
        if (saved.ok) {
          setStatusSuccess(`Verification captured for ${challenge.hostname}. Retrying request...`);
          setIsRetrying(true);
          try {
            await onVerifiedRetry();
            onClose();
          } finally {
            setIsRetrying(false);
          }
        }
      }
    } catch {
      // Ignore unrelated WebView postMessage events
    }
  };

  const handleDirectBrowserRetry = async () => {
    setIsRetrying(true);
    setStatusError(null);
    try {
      await onVerifiedRetry({ useDirectBrowser: true });
      onClose();
    } catch (err: any) {
      setStatusError(err?.message || 'Direct browser request failed.');
    } finally {
      setIsRetrying(false);
    }
  };

  const handleAlternateGatewayRetry = async (altUrl: string) => {
    setIsRetrying(true);
    setStatusError(null);
    try {
      await onVerifiedRetry({ alternateBaseUrl: altUrl });
      onClose();
    } catch (err: any) {
      setStatusError(err?.message || `Alternate gateway ${altUrl} failed.`);
    } finally {
      setIsRetrying(false);
    }
  };

  const handleOpenVerificationPage = () => {
    if (!verificationUrl) return;
    Linking.openURL(verificationUrl).catch(() => {
      setStatusError('Could not open browser tab automatically. Copy the URL below and open it directly.');
    });
  };

  const handleClearStored = () => {
    clearWafClearance(challenge.targetUrl);
    setStatusSuccess(`Cleared memory session clearance for ${challenge.hostname}.`);
    setStatusError(null);
  };

  const isNative = Platform.OS !== 'web';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <ShieldAlert size={20} color={IDE.warning} />
              <View style={{ flex: 1 }}>
                <Text style={styles.title} numberOfLines={1}>
                  Provider Verification Required
                </Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {challenge.vendor} · {challenge.hostname || 'Upstream Host'}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityLabel="Close verification modal"
            >
              <X size={20} color={IDE.muted} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scrollBody}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* Clear Explanation */}
            <View style={styles.infoBox}>
              <Text style={styles.infoTitle}>Why did this pause?</Text>
              <Text style={styles.infoBody}>
                The upstream provider returned an HTML firewall/captcha verification page instead of
                JSON. Complete human verification below to continue cleanly without modifying your
                API key.
              </Text>
              <Text style={styles.monoUrl} selectable numberOfLines={2}>
                Target: {challenge.targetUrl}
              </Text>
            </View>

            {/* Active Clearance Status */}
            {activeMeta && (
              <View style={styles.activeClearanceBox}>
                <View style={styles.activeClearanceRow}>
                  <ShieldCheck size={16} color={IDE.accent} />
                  <Text style={styles.activeClearanceText}>
                    Active memory clearance for {activeMeta.hostname} (expires in{' '}
                    {Math.max(1, Math.round((activeMeta.expiresAt - Date.now()) / 60000))}m)
                  </Text>
                </View>
                <TouchableOpacity style={styles.clearBtn} onPress={handleClearStored}>
                  <Trash2 size={14} color={IDE.muted} />
                  <Text style={styles.clearBtnText}>Clear</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Native Embedded Interactive WebView */}
            {isNative && !showManualOnNative && (
              <View style={styles.webViewSection}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionLabel}>
                    Solve Captcha Directly In-App ({challenge.hostname})
                  </Text>
                  <TouchableOpacity
                    style={styles.textLinkBtn}
                    onPress={() => setShowManualOnNative(true)}
                  >
                    <Text style={styles.textLinkText}>Manual Cookie</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.webViewFrame}>
                  {webViewLoading && (
                    <View style={styles.webViewLoader}>
                      <ActivityIndicator size="small" color={IDE.primary} />
                      <Text style={styles.loaderText}>Loading verification challenge...</Text>
                    </View>
                  )}
                  <WebView
                    source={{ uri: verificationUrl }}
                    onLoadEnd={() => setWebViewLoading(false)}
                    injectedJavaScript={NATIVE_COOKIE_POLL_SCRIPT}
                    onMessage={handleNativeWebViewMessage}
                    javaScriptEnabled
                    domStorageEnabled
                    sharedCookiesEnabled
                    thirdPartyCookiesEnabled
                    style={styles.webView}
                  />
                </View>
                <Text style={styles.helperText}>
                  Once you solve the slider/challenge above, Dev0 detects the host-scoped clearance
                  in memory and retries automatically.
                </Text>
              </View>
            )}

            {/* Web Guided Verification Flow (or Native Manual Fallback) */}
            {(!isNative || showManualOnNative) && (
              <View style={styles.stepsSection}>
                {isNative && (
                  <TouchableOpacity
                    style={styles.secondaryFullBtn}
                    onPress={() => setShowManualOnNative(false)}
                  >
                    <Globe size={16} color={IDE.primary} />
                    <Text style={styles.secondaryFullBtnText}>Switch Back to In-App WebView</Text>
                  </TouchableOpacity>
                )}

                {/* Alternate Gateways (if configured on profile) */}
                {challenge.suggestedAlternateUrls.length > 0 && (
                  <View style={styles.stepCard}>
                    <Text style={styles.stepTitle}>Alternate Configured Gateways</Text>
                    <Text style={styles.stepDesc}>
                      Retry immediately using an alternate base URL defined on this provider profile:
                    </Text>
                    <View style={styles.altList}>
                      {challenge.suggestedAlternateUrls.map(altUrl => (
                        <TouchableOpacity
                          key={altUrl}
                          style={styles.altBtn}
                          onPress={() => handleAlternateGatewayRetry(altUrl)}
                          disabled={isRetrying}
                        >
                          <Globe size={15} color={IDE.primary} />
                          <Text style={styles.altBtnText} numberOfLines={1}>
                            Retry via {altUrl}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}

                {/* Step 1: Open Provider Page / Direct Browser Retry */}
                <View style={styles.stepCard}>
                  <Text style={styles.stepTitle}>Step 1 · Verify on Your Own IP</Text>
                  <Text style={styles.stepDesc}>
                    Open the provider verification page in your browser to solve the slider or bot
                    check, or test a direct browser request from your current IP.
                  </Text>
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      style={[styles.primaryOutlineBtn, { flex: 1 }]}
                      onPress={handleOpenVerificationPage}
                      disabled={isRetrying}
                    >
                      <ExternalLink size={15} color={IDE.primary} />
                      <Text style={styles.primaryOutlineBtnText}>Open Verification Page</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.neutralBtn, { flex: 1 }]}
                      onPress={handleDirectBrowserRetry}
                      disabled={isRetrying}
                    >
                      <Globe size={15} color={IDE.text} />
                      <Text style={styles.neutralBtnText}>Direct Browser Retry</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Step 2: Ephemeral Host-Scoped Session Clearance */}
                <View style={styles.stepCard}>
                  <View style={styles.stepTitleRow}>
                    <KeyRound size={15} color={IDE.accent} />
                    <Text style={styles.stepTitle}>
                      Step 2 · Apply Host-Scoped Session Clearance (Optional)
                    </Text>
                  </View>
                  <Text style={styles.stepDesc}>
                    After solving the captcha on {challenge.hostname}, copy the clearance cookie
                    (e.g. acw_sc__v2=... or cf_clearance=...) from your browser DevTools and paste
                    it below. Stored strictly in memory for {challenge.hostname} only (30 min TTL,
                    never saved to disk, never forwarded across redirects).
                  </Text>
                  <TextInput
                    style={styles.cookieInput}
                    value={cookieInput}
                    onChangeText={text => {
                      setCookieInput(text);
                      if (statusError) setStatusError(null);
                    }}
                    placeholder="acw_sc__v2=...; or cf_clearance=..."
                    placeholderTextColor={IDE.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry
                  />
                </View>
              </View>
            )}

            {/* Feedback banners */}
            {statusError && (
              <View style={styles.errorBanner}>
                <ShieldAlert size={15} color={IDE.danger} />
                <Text style={styles.errorText}>{statusError}</Text>
              </View>
            )}
            {statusSuccess && (
              <View style={styles.successBanner}>
                <CheckCircle2 size={15} color={IDE.accent} />
                <Text style={styles.successText}>{statusSuccess}</Text>
              </View>
            )}
          </ScrollView>

          {/* Footer */}
          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={isRetrying}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.retryBtn, isRetrying && { opacity: 0.65 }]}
              onPress={handleApplyAndRetry}
              disabled={isRetrying}
            >
              {isRetrying ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <RefreshCw size={15} color="#fff" />
              )}
              <Text style={styles.retryBtnText}>
                {isRetrying ? 'Retrying...' : 'Verify & Retry'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    maxWidth: 540,
    maxHeight: '88%',
    backgroundColor: IDE.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: IDE.border,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: IDE.border,
    gap: 12,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  title: {
    color: IDE.text,
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    color: IDE.warning,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  closeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  scrollBody: {
    flexShrink: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 12,
  },
  infoBox: {
    backgroundColor: IDE.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: IDE.border,
    padding: 12,
    gap: 6,
  },
  infoTitle: {
    color: IDE.text,
    fontSize: 13,
    fontWeight: '700',
  },
  infoBody: {
    color: IDE.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  monoUrl: {
    color: IDE.muted,
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginTop: 2,
  },
  activeClearanceBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: IDE.accent + '14',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: IDE.accent + '50',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  activeClearanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  activeClearanceText: {
    color: IDE.accent,
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  clearBtnText: {
    color: IDE.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  webViewSection: {
    gap: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionLabel: {
    color: IDE.text,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  textLinkBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  textLinkText: {
    color: IDE.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  webViewFrame: {
    height: 320,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: IDE.border,
    backgroundColor: '#ffffff',
  },
  webView: {
    flex: 1,
  },
  webViewLoader: {
    position: 'absolute',
    inset: 0,
    zIndex: 2,
    backgroundColor: IDE.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  loaderText: {
    color: IDE.muted,
    fontSize: 12,
  },
  helperText: {
    color: IDE.muted,
    fontSize: 12,
    lineHeight: 17,
  },
  stepsSection: {
    gap: 12,
  },
  stepCard: {
    backgroundColor: IDE.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: IDE.border,
    padding: 12,
    gap: 8,
  },
  stepTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepTitle: {
    color: IDE.text,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  stepDesc: {
    color: IDE.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  primaryOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: IDE.primary + '1A',
    borderWidth: 1,
    borderColor: IDE.primary,
    minWidth: 150,
  },
  primaryOutlineBtnText: {
    color: IDE.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  neutralBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    minWidth: 150,
  },
  neutralBtnText: {
    color: IDE.text,
    fontSize: 13,
    fontWeight: '600',
  },
  secondaryFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.primary,
    paddingHorizontal: 12,
  },
  secondaryFullBtnText: {
    color: IDE.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  altList: {
    gap: 8,
  },
  altBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.primary + '60',
  },
  altBtnText: {
    color: IDE.primary,
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  cookieInput: {
    minHeight: 44,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: IDE.text,
    fontSize: 13,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    backgroundColor: IDE.danger + '16',
    borderWidth: 1,
    borderColor: IDE.danger + '60',
  },
  errorText: {
    color: IDE.danger,
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    backgroundColor: IDE.accent + '16',
    borderWidth: 1,
    borderColor: IDE.accent + '60',
  },
  successText: {
    color: IDE.accent,
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    backgroundColor: IDE.bg,
  },
  cancelBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  cancelBtnText: {
    color: IDE.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: IDE.primary,
  },
  retryBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
