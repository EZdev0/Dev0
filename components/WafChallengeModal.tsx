import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  KeyRound,
  Monitor,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import { useApp } from '@/providers/AppProvider';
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
  /** Called after user completes verification (native WebView, live web frame, remote browser, or manual clearance) to retry the blocked request. */
  onVerifiedRetry: (options?: {
    useDirectBrowser?: boolean;
    alternateBaseUrl?: string;
  }) => Promise<void> | void;
}

type WebEngineMode = 'proxy-iframe' | 'remote-browser';

interface ActiveWebSession {
  mode: WebEngineMode;
  sessionToken: string;
  iframeUrl?: string;
  viewerUrl?: string;
  remoteSessionId?: string;
  allowedHost: string;
  expiresAt: number;
  engineLabel: string;
}

interface WebCapabilities {
  proxyAvailable: boolean;
  remoteBrowserAvailable: boolean;
  remoteBrowserLabel: string | null;
  recommendedMode: WebEngineMode;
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

function formatCountdown(expiresAt: number | null, nowMs: number): string {
  if (!expiresAt) return '--:--';
  const remainingSec = Math.max(0, Math.floor((expiresAt - nowMs) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function WafChallengeModal({
  visible,
  challenge,
  onClose,
  onVerifiedRetry,
}: WafChallengeModalProps) {
  const { settings } = useApp();
  const isNative = Platform.OS !== 'web';

  const [cookieInput, setCookieInput] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);

  // Native WebView states (preserved untouched)
  const [webViewLoading, setWebViewLoading] = useState(true);
  const [showManualOnNative, setShowManualOnNative] = useState(false);

  // Web Live Captcha Hybrid 2-Method states
  const [capabilities, setCapabilities] = useState<WebCapabilities | null>(null);
  const [webSession, setWebSession] = useState<ActiveWebSession | null>(null);
  const [sessionBooting, setSessionBooting] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeReloadKey, setIframeReloadKey] = useState(0);
  const [advancedExpanded, setAdvancedExpanded] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [liveCookieDetected, setLiveCookieDetected] = useState(false);

  const activeSessionRef = useRef<ActiveWebSession | null>(null);
  const latestClientCookieRef = useRef<string>('');
  const hasAutoRetriedRef = useRef<boolean>(false);
  const isCheckingStatusRef = useRef<boolean>(false);

  const remoteBrowserUrl = settings?.remoteBrowserUrl?.trim() || undefined;
  const remoteBrowserApiKey = settings?.remoteBrowserApiKey?.trim() || undefined;

  const activeMeta = challenge ? getWafClearanceMetadata(challenge.targetUrl) : null;

  const releaseWebSession = useCallback(
    async (sessionToRelease: ActiveWebSession | null) => {
      if (!sessionToRelease || isNative) return;
      try {
        await fetch('/api/waf-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'release',
            sessionToken: sessionToRelease.sessionToken,
            remoteBrowserUrl,
            remoteBrowserApiKey,
          }),
        });
      } catch {
        // Best-effort cleanup
      }
    },
    [isNative, remoteBrowserApiKey, remoteBrowserUrl],
  );

  const startWebSession = useCallback(
    async (targetUrl: string, preferredMode: 'auto' | WebEngineMode = 'auto') => {
      if (isNative) return;

      // Cleanly release any previous active session first
      if (activeSessionRef.current) {
        const prev = activeSessionRef.current;
        activeSessionRef.current = null;
        void releaseWebSession(prev);
      }

      setSessionBooting(true);
      setIframeLoaded(false);
      setStatusError(null);
      setStatusSuccess(null);
      setStatusNote(null);
      setLiveCookieDetected(false);
      latestClientCookieRef.current = '';
      hasAutoRetriedRef.current = false;

      try {
        // Fast capabilities handshake on first open
        if (preferredMode === 'auto') {
          try {
            const capRes = await fetch('/api/waf-session', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'capabilities',
                remoteBrowserUrl,
                remoteBrowserApiKey,
              }),
            });
            const capData = await capRes.json().catch(() => null);
            if (capData?.ok) {
              setCapabilities({
                proxyAvailable: Boolean(capData.proxyAvailable),
                remoteBrowserAvailable: Boolean(capData.remoteBrowserAvailable),
                remoteBrowserLabel: capData.remoteBrowserLabel || null,
                recommendedMode:
                  capData.recommendedMode === 'remote-browser' ? 'remote-browser' : 'proxy-iframe',
              });
            }
          } catch {
            // Non-blocking: start endpoint handles fallback automatically
          }
        }

        const startRes = await fetch('/api/waf-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'start',
            targetUrl,
            preferredMode,
            remoteBrowserUrl,
            remoteBrowserApiKey,
          }),
        });
        const data = await startRes.json().catch(() => ({}));

        if (!startRes.ok || !data?.ok || !data?.sessionToken) {
          setWebSession(null);
          setStatusError(
            data?.error ||
              'Could not initialize live challenge frame. Try Direct Retry or More Options below.',
          );
          return;
        }

        const nextSession: ActiveWebSession = {
          mode: data.mode === 'remote-browser' ? 'remote-browser' : 'proxy-iframe',
          sessionToken: String(data.sessionToken),
          iframeUrl: typeof data.iframeUrl === 'string' ? data.iframeUrl : undefined,
          viewerUrl: typeof data.viewerUrl === 'string' ? data.viewerUrl : undefined,
          remoteSessionId:
            typeof data.remoteSessionId === 'string' ? data.remoteSessionId : undefined,
          allowedHost: String(data.allowedHost || ''),
          expiresAt: Number(data.expiresAt || Date.now() + 10 * 60 * 1000),
          engineLabel:
            String(
              data.engineLabel ||
                (data.mode === 'remote-browser'
                  ? 'Steel Remote Browser'
                  : 'Built-in Live Captcha Frame'),
            ),
        };

        activeSessionRef.current = nextSession;
        setWebSession(nextSession);
        setIframeReloadKey(k => k + 1);
        if (typeof data.note === 'string' && data.note) {
          setStatusNote(data.note);
        }
      } catch (err: any) {
        setWebSession(null);
        setStatusError(
          err?.message ||
            'Live verification server unreachable. Try Direct Retry or More Options below.',
        );
      } finally {
        setSessionBooting(false);
      }
    },
    [isNative, releaseWebSession, remoteBrowserApiKey, remoteBrowserUrl],
  );

  const completeAutoVerification = useCallback(
    async (capturedCookieHeader: string) => {
      if (!challenge || hasAutoRetriedRef.current) return;
      hasAutoRetriedRef.current = true;

      if (capturedCookieHeader && capturedCookieHeader.trim()) {
        const saved = setWafClearanceForUrl(
          challenge.targetUrl,
          capturedCookieHeader,
          challenge.vendor,
        );
        if (!saved.ok) {
          hasAutoRetriedRef.current = false;
          setStatusError(saved.error || 'Captured clearance cookie was invalid.');
          return;
        }
      }

      setStatusError(null);
      setStatusSuccess(`Clearance captured for ${challenge.hostname} · Retrying automatically...`);
      setIsRetrying(true);

      const sessionToClean = activeSessionRef.current;
      activeSessionRef.current = null;
      if (sessionToClean) {
        void releaseWebSession(sessionToClean);
      }

      // Brief 350ms confirmation beat so the user sees clearance succeeded before auto-closing
      await new Promise(resolve => setTimeout(resolve, 350));

      try {
        await onVerifiedRetry();
        onClose();
      } catch (err: any) {
        hasAutoRetriedRef.current = false;
        setStatusError(
          err?.message ||
            'Clearance was captured, but retry still failed. Try Reload or Direct Retry.',
        );
      } finally {
        setIsRetrying(false);
      }
    },
    [challenge, onClose, onVerifiedRetry, releaseWebSession],
  );

  const pollOrVerifyWebSession = useCallback(
    async (forceVerify: boolean = false, overrideClientCookie?: string) => {
      const current = activeSessionRef.current;
      if (!current || isNative || hasAutoRetriedRef.current) return;
      if (isCheckingStatusRef.current && !forceVerify) return;

      isCheckingStatusRef.current = true;
      try {
        const clientCookie =
          overrideClientCookie !== undefined
            ? overrideClientCookie
            : latestClientCookieRef.current;

        const res = await fetch('/api/waf-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: forceVerify ? 'verify' : 'status',
            sessionToken: current.sessionToken,
            clientCookieHeader: clientCookie || undefined,
            forceVerify,
            remoteBrowserUrl,
            remoteBrowserApiKey,
          }),
        });
        const data = await res.json().catch(() => ({}));

        if (data?.expired) {
          setStatusError('Verification session expired. Tap Reload to start a fresh frame.');
          return;
        }

        if (data?.hasClearance && !liveCookieDetected) {
          setLiveCookieDetected(true);
        }

        if (data?.ok && data?.solved) {
          const finalCookie =
            (typeof data.cookieHeader === 'string' && data.cookieHeader) || clientCookie || '';
          await completeAutoVerification(finalCookie);
        } else if (forceVerify) {
          setStatusError(
            'Challenge does not appear completed yet. Finish the slider/captcha inside the frame above, or try Direct Retry.',
          );
        }
      } catch {
        if (forceVerify) {
          setStatusError('Could not verify session status. Try again or use Direct Retry.');
        }
      } finally {
        isCheckingStatusRef.current = false;
      }
    },
    [
      completeAutoVerification,
      isNative,
      liveCookieDetected,
      remoteBrowserApiKey,
      remoteBrowserUrl,
    ],
  );

  // Initialize / tear down whenever modal opens or closes
  useEffect(() => {
    if (visible && challenge) {
      setCookieInput('');
      setStatusError(null);
      setStatusSuccess(null);
      setStatusNote(null);
      setIsRetrying(false);
      setWebViewLoading(true);
      setShowManualOnNative(false);
      setAdvancedExpanded(false);
      setLiveCookieDetected(false);
      latestClientCookieRef.current = '';
      hasAutoRetriedRef.current = false;

      if (!isNative) {
        void startWebSession(challenge.targetUrl, 'auto');
      }
    } else if (!visible && activeSessionRef.current) {
      const toRelease = activeSessionRef.current;
      activeSessionRef.current = null;
      setWebSession(null);
      void releaseWebSession(toRelease);
    }
  }, [visible, challenge?.targetUrl, isNative, startWebSession, releaseWebSession]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (activeSessionRef.current) {
        const toRelease = activeSessionRef.current;
        activeSessionRef.current = null;
        void releaseWebSession(toRelease);
      }
    };
  }, [releaseWebSession]);

  // Live 1s countdown clock for active Web verification session
  useEffect(() => {
    if (!visible || isNative || !webSession) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [visible, isNative, webSession]);

  // Web postMessage listener for Method 1 same-origin interactive proxy bridge
  useEffect(() => {
    if (!visible || isNative || typeof window === 'undefined') return;

    const handleWindowMessage = (event: MessageEvent) => {
      try {
        if (event.origin !== window.location.origin) return;
        const data = event.data;
        if (!data || typeof data !== 'object' || data.type !== 'dev0_waf_proxy_event') return;

        const current = activeSessionRef.current;
        if (!current || data.sessionToken !== current.sessionToken) return;

        if (typeof data.cookieHeader === 'string' && data.cookieHeader.trim()) {
          latestClientCookieRef.current = data.cookieHeader.trim();
        }

        if (data.event === 'loaded') {
          setIframeLoaded(true);
        }

        if (data.hasClearance) {
          setLiveCookieDetected(true);
        }

        if (
          data.event === 'solved' ||
          data.event === 'json_detected' ||
          (data.event === 'cookie_update' && data.hasClearance)
        ) {
          void pollOrVerifyWebSession(
            true,
            typeof data.cookieHeader === 'string' ? data.cookieHeader : undefined,
          );
        }
      } catch {
        // Ignore unrelated postMessage events
      }
    };

    window.addEventListener('message', handleWindowMessage);
    return () => window.removeEventListener('message', handleWindowMessage);
  }, [visible, isNative, pollOrVerifyWebSession]);

  // Gentle 2s background poller (drives Method 2 Steel /context extraction + Method 1 server jar sync)
  useEffect(() => {
    if (!visible || isNative || !webSession) return;
    const poller = setInterval(() => {
      void pollOrVerifyWebSession(false);
    }, 2200);
    return () => clearInterval(poller);
  }, [visible, isNative, webSession, pollOrVerifyWebSession]);

  if (!challenge) return null;

  const verificationUrl = challenge.origin || challenge.targetUrl;

  const handleClose = () => {
    if (activeSessionRef.current) {
      const toRelease = activeSessionRef.current;
      activeSessionRef.current = null;
      setWebSession(null);
      void releaseWebSession(toRelease);
    }
    onClose();
  };

  const handleApplyAndRetry = async () => {
    setStatusError(null);
    setStatusSuccess(null);

    // Manual pasted cookie takes priority if user typed one
    if (cookieInput.trim()) {
      const saved = setWafClearanceForUrl(challenge.targetUrl, cookieInput, challenge.vendor);
      if (!saved.ok) {
        setStatusError(saved.error || 'Invalid clearance cookie format.');
        return;
      }
      setStatusSuccess(`Session clearance stored in memory for ${challenge.hostname} (30 min TTL).`);
      setIsRetrying(true);
      try {
        await onVerifiedRetry();
        handleClose();
      } catch (err: any) {
        setStatusError(err?.message || 'Retry failed. Ensure the verification challenge is complete.');
      } finally {
        setIsRetrying(false);
      }
      return;
    }

    // On Web with an active live verification session -> force an immediate server verification check
    if (!isNative && activeSessionRef.current) {
      setIsRetrying(true);
      try {
        await pollOrVerifyWebSession(true);
      } finally {
        setIsRetrying(false);
      }
      return;
    }

    if (!activeMeta) {
      setStatusError(
        'Complete the challenge above, try Direct Retry, or paste a clearance cookie in More Options.',
      );
      return;
    }

    setIsRetrying(true);
    try {
      await onVerifiedRetry();
      handleClose();
    } catch (err: any) {
      setStatusError(err?.message || 'Retry failed. Ensure the verification challenge is complete.');
    } finally {
      setIsRetrying(false);
    }
  };

  const handleNativeWebViewMessage = async (event: any) => {
    try {
      const payload = JSON.parse(event?.nativeEvent?.data || '{}');
      if (
        payload?.type === 'waf_clearance' &&
        typeof payload.cookie === 'string' &&
        payload.cookie.trim()
      ) {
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
      handleClose();
    } catch (err: any) {
      setStatusError(err?.message || 'Direct browser request failed (CORS or IP block).');
    } finally {
      setIsRetrying(false);
    }
  };

  const handleAlternateGatewayRetry = async (altUrl: string) => {
    setIsRetrying(true);
    setStatusError(null);
    try {
      await onVerifiedRetry({ alternateBaseUrl: altUrl });
      handleClose();
    } catch (err: any) {
      setStatusError(err?.message || `Alternate gateway ${altUrl} failed.`);
    } finally {
      setIsRetrying(false);
    }
  };

  const handleOpenVerificationPage = () => {
    if (!verificationUrl || !/^https?:\/\//i.test(verificationUrl.trim())) return;
    Linking.openURL(verificationUrl.trim()).catch(() => {
      setStatusError('Could not open browser tab automatically. Copy the URL and open it directly.');
    });
  };

  const handleClearStored = () => {
    clearWafClearance(challenge.targetUrl);
    setStatusSuccess(`Cleared memory session clearance for ${challenge.hostname}.`);
    setStatusError(null);
  };

  const handleReloadLiveChallenge = () => {
    if (!challenge) return;
    const targetMode: 'auto' | WebEngineMode = webSession ? webSession.mode : 'auto';
    void startWebSession(challenge.targetUrl, targetMode);
  };

  const activeFrameSrc =
    webSession?.mode === 'remote-browser' ? webSession.viewerUrl : webSession?.iframeUrl;

  const headerMetaLine = isNative
    ? `${challenge.vendor} · ${challenge.hostname || 'Upstream Host'}`
    : `${challenge.vendor} · ${challenge.hostname || 'Upstream Host'}${
        webSession ? ` · ${webSession.engineLabel}` : ''
      }`;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, !isNative && styles.sheetWeb]}>
          {/* Compact Top Header (< 15% mobile height cap, zero-pill middot metadata) */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <ShieldAlert size={18} color={IDE.warning} />
              <View style={{ flex: 1 }}>
                <Text style={styles.title} numberOfLines={1}>
                  Provider Verification
                </Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {headerMetaLine}
                </Text>
              </View>
            </View>

            <View style={styles.headerActions}>
              {!isNative && webSession && (
                <Text style={styles.countdownText}>
                  {formatCountdown(webSession.expiresAt, nowMs)}
                </Text>
              )}
              {!isNative && (
                <TouchableOpacity
                  style={styles.iconActionBtn}
                  onPress={handleReloadLiveChallenge}
                  disabled={sessionBooting || isRetrying}
                  accessibilityLabel="Reload verification challenge"
                >
                  <RotateCw size={17} color={IDE.textSecondary} />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.iconActionBtn}
                onPress={handleClose}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                accessibilityLabel="Close verification modal"
              >
                <X size={18} color={IDE.muted} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView
            style={styles.scrollBody}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* Active Memory Clearance Strip */}
            {activeMeta && (
              <View style={styles.activeClearanceBox}>
                <View style={styles.activeClearanceRow}>
                  <ShieldCheck size={15} color={IDE.accent} />
                  <Text style={styles.activeClearanceText}>
                    Active memory clearance for {activeMeta.hostname} ·{' '}
                    {Math.max(1, Math.round((activeMeta.expiresAt - Date.now()) / 60000))}m left
                  </Text>
                </View>
                <TouchableOpacity style={styles.clearBtn} onPress={handleClearStored}>
                  <Trash2 size={14} color={IDE.muted} />
                  <Text style={styles.clearBtnText}>Clear</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ============================================================== */}
            {/*  NATIVE PLATFORM: Embedded react-native-webview (Preserved)    */}
            {/* ============================================================== */}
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
                  Once you solve the slider/challenge above, Dev0 captures the host-scoped clearance
                  in memory and retries automatically.
                </Text>
              </View>
            )}

            {isNative && showManualOnNative && (
              <View style={styles.stepsSection}>
                <TouchableOpacity
                  style={styles.secondaryFullBtn}
                  onPress={() => setShowManualOnNative(false)}
                >
                  <Globe size={16} color={IDE.primary} />
                  <Text style={styles.secondaryFullBtnText}>Switch Back to In-App WebView</Text>
                </TouchableOpacity>
                <View style={styles.stepCard}>
                  <View style={styles.stepTitleRow}>
                    <KeyRound size={15} color={IDE.accent} />
                    <Text style={styles.stepTitle}>Manual Host-Scoped Clearance Cookie</Text>
                  </View>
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

            {/* ============================================================== */}
            {/*  WEB PLATFORM: Hybrid 2-Method Live Captcha Stage              */}
            {/* ============================================================== */}
            {!isNative && (
              <View style={styles.webStageWrap}>
                {/* Single-line segmented mode control (all controls >= 44px height) */}
                <View style={styles.modeBar}>
                  <TouchableOpacity
                    style={[
                      styles.modeBtn,
                      webSession?.mode === 'proxy-iframe' && styles.modeBtnActive,
                    ]}
                    onPress={() => void startWebSession(challenge.targetUrl, 'proxy-iframe')}
                    disabled={sessionBooting || isRetrying}
                  >
                    <Globe
                      size={14}
                      color={
                        webSession?.mode === 'proxy-iframe' ? '#ffffff' : IDE.textSecondary
                      }
                    />
                    <Text
                      style={[
                        styles.modeBtnText,
                        webSession?.mode === 'proxy-iframe' && styles.modeBtnTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      Live Frame
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.modeBtn,
                      webSession?.mode === 'remote-browser' && styles.modeBtnActive,
                    ]}
                    onPress={() => void startWebSession(challenge.targetUrl, 'remote-browser')}
                    disabled={sessionBooting || isRetrying}
                  >
                    <Monitor
                      size={14}
                      color={
                        webSession?.mode === 'remote-browser' ? '#ffffff' : IDE.textSecondary
                      }
                    />
                    <Text
                      style={[
                        styles.modeBtnText,
                        webSession?.mode === 'remote-browser' && styles.modeBtnTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {capabilities?.remoteBrowserAvailable
                        ? 'Remote Browser'
                        : 'Docker Browser'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.modeBtn}
                    onPress={handleDirectBrowserRetry}
                    disabled={sessionBooting || isRetrying}
                  >
                    <RefreshCw size={14} color={IDE.textSecondary} />
                    <Text style={styles.modeBtnText} numberOfLines={1}>
                      Direct Retry
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Concise status instruction line */}
                <View style={styles.stageCaptionRow}>
                  <Text style={styles.stageCaption} numberOfLines={2}>
                    {sessionBooting
                      ? 'Preparing live challenge frame...'
                      : liveCookieDetected
                        ? `Clearance token detected for ${challenge.hostname} — verifying with provider...`
                        : webSession?.mode === 'remote-browser'
                          ? 'Complete the captcha in the live remote Chromium view below. Clearance is captured and retried automatically.'
                          : 'Complete the captcha directly below. Clearance is captured automatically on every device and your request retries immediately.'}
                  </Text>
                </View>

                {/* Live Interactive Captcha Iframe Canvas */}
                <View
                  style={[
                    styles.liveFrameShell,
                    webSession?.mode === 'remote-browser' && styles.liveFrameShellDark,
                  ]}
                >
                  {(sessionBooting || (activeFrameSrc && !iframeLoaded)) && (
                    <View style={styles.frameLoadingOverlay}>
                      <ActivityIndicator size="small" color={IDE.primary} />
                      <Text style={styles.loaderText}>
                        {sessionBooting
                          ? 'Connecting live challenge...'
                          : 'Rendering Captcha widget...'}
                      </Text>
                    </View>
                  )}

                  {activeFrameSrc ? (
                    React.createElement('iframe', {
                      key: `${webSession?.sessionToken || 'waf'}-${iframeReloadKey}`,
                      src: activeFrameSrc,
                      title: `${challenge.vendor} Live Verification`,
                      sandbox:
                        webSession?.mode === 'proxy-iframe'
                          ? 'allow-scripts allow-forms allow-same-origin allow-popups'
                          : undefined,
                      allow:
                        webSession?.mode === 'remote-browser'
                          ? 'clipboard-read; clipboard-write'
                          : undefined,
                      referrerPolicy: 'no-referrer',
                      onLoad: () => setIframeLoaded(true),
                      style: {
                        width: '100%',
                        height: '100%',
                        minHeight: 440,
                        border: 'none',
                        display: 'block',
                        backgroundColor:
                          webSession?.mode === 'remote-browser' ? '#0b1220' : '#ffffff',
                      },
                    })
                  ) : !sessionBooting ? (
                    <View style={styles.frameEmptyState}>
                      <ShieldAlert size={24} color={IDE.warning} />
                      <Text style={styles.frameEmptyTitle}>Live Frame Not Active</Text>
                      <Text style={styles.frameEmptyBody}>
                        Tap Live Frame to reload the built-in interactive challenge, or use Direct
                        Retry / More Options below.
                      </Text>
                    </View>
                  ) : null}
                </View>

                {statusNote && <Text style={styles.noteText}>{statusNote}</Text>}

                {/* Collapsed More Options / Manual Clearance Accordion (zero mobile DevTools clutter) */}
                <View style={styles.advancedAccordion}>
                  <TouchableOpacity
                    style={styles.advancedToggle}
                    onPress={() => setAdvancedExpanded(prev => !prev)}
                  >
                    <Text style={styles.advancedToggleText}>
                      More Options & Manual Clearance
                    </Text>
                    {advancedExpanded ? (
                      <ChevronUp size={16} color={IDE.muted} />
                    ) : (
                      <ChevronDown size={16} color={IDE.muted} />
                    )}
                  </TouchableOpacity>

                  {advancedExpanded && (
                    <View style={styles.advancedBody}>
                      <Text style={styles.monoUrl} selectable numberOfLines={2}>
                        Target: {challenge.targetUrl}
                      </Text>

                      {/* Alternate Configured Gateways */}
                      {challenge.suggestedAlternateUrls.length > 0 && (
                        <View style={styles.altList}>
                          <Text style={styles.advancedSubLabel}>Alternate Gateways</Text>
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
                      )}

                      <View style={styles.actionRow}>
                        <TouchableOpacity
                          style={[styles.neutralBtn, { flex: 1 }]}
                          onPress={handleOpenVerificationPage}
                          disabled={isRetrying}
                        >
                          <ExternalLink size={15} color={IDE.text} />
                          <Text style={styles.neutralBtnText}>Open External Tab</Text>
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

                      <View style={styles.manualCookieWrap}>
                        <View style={styles.stepTitleRow}>
                          <KeyRound size={14} color={IDE.accent} />
                          <Text style={styles.advancedSubLabel}>
                            Optional Manual Clearance Cookie ({challenge.hostname} only, 30m memory TTL)
                          </Text>
                        </View>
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
                </View>
              </View>
            )}

            {/* Semantic Feedback Banners (text + icon + color) */}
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

          {/* Compact Bottom Action Bar */}
          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={handleClose} disabled={isRetrying}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.retryBtn, isRetrying && { opacity: 0.65 }]}
              onPress={handleApplyAndRetry}
              disabled={isRetrying || sessionBooting}
            >
              {isRetrying ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <RefreshCw size={15} color="#fff" />
              )}
              <Text style={styles.retryBtnText}>
                {isRetrying
                  ? 'Verifying...'
                  : cookieInput.trim()
                    ? 'Apply & Retry'
                    : 'Check & Retry Now'}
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
    backgroundColor: 'rgba(2, 6, 23, 0.82)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  sheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '92%',
    backgroundColor: IDE.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: IDE.border,
    overflow: 'hidden',
  },
  sheetWeb: {
    maxWidth: 740,
    maxHeight: '94%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: IDE.border,
    backgroundColor: IDE.bg,
    gap: 10,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    color: IDE.text,
    fontSize: 15,
    fontWeight: '700',
  },
  subtitle: {
    color: IDE.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  countdownText: {
    color: IDE.muted,
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontVariant: ['tabular-nums'],
    paddingHorizontal: 6,
  },
  iconActionBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  scrollBody: {
    flexShrink: 1,
  },
  scrollContent: {
    padding: 14,
    gap: 10,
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
    paddingVertical: 8,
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
  webStageWrap: {
    gap: 10,
  },
  modeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: IDE.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: IDE.border,
    padding: 4,
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  modeBtnActive: {
    backgroundColor: IDE.primary,
  },
  modeBtnText: {
    color: IDE.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  modeBtnTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  stageCaptionRow: {
    paddingHorizontal: 2,
  },
  stageCaption: {
    color: IDE.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  liveFrameShell: {
    height: 460,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: IDE.border,
    backgroundColor: '#ffffff',
    position: 'relative',
  },
  liveFrameShellDark: {
    backgroundColor: '#0b1220',
  },
  frameLoadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  frameEmptyState: {
    flex: 1,
    backgroundColor: IDE.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
  },
  frameEmptyTitle: {
    color: IDE.text,
    fontSize: 14,
    fontWeight: '700',
  },
  frameEmptyBody: {
    color: IDE.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 340,
  },
  noteText: {
    color: IDE.muted,
    fontSize: 11,
    lineHeight: 16,
  },
  advancedAccordion: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: IDE.border,
    backgroundColor: IDE.bg,
    overflow: 'hidden',
  },
  advancedToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingHorizontal: 12,
  },
  advancedToggleText: {
    color: IDE.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  advancedBody: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: IDE.border,
    paddingTop: 10,
  },
  advancedSubLabel: {
    color: IDE.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  manualCookieWrap: {
    gap: 6,
  },
  monoUrl: {
    color: IDE.muted,
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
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
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  textLinkText: {
    color: IDE.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  webViewFrame: {
    height: 360,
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
    color: IDE.textSecondary,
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
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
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
    minWidth: 140,
  },
  neutralBtnText: {
    color: IDE.text,
    fontSize: 12,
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
    gap: 6,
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
    padding: 10,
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
    padding: 10,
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
    paddingHorizontal: 14,
    paddingVertical: 10,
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
    minHeight: 48,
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
