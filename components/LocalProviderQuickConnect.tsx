import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  Check,
  Copy,
  Download,
  Globe,
  Laptop,
  Radar,
} from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import {
  detectBrowserEnvironment,
  generateLocalLauncherScript,
  LocalEngineKind,
  LocalScanResult,
  scanLocalServerEndpoints,
} from '@/utils/local-connect-helper';

interface LocalProviderQuickConnectProps {
  engine: LocalEngineKind;
  currentUrl: string;
  onApplyUrl: (normalizedUrl: string, shouldFetch?: boolean) => void;
  onScanConnected?: (workingUrl: string, models: string[]) => void;
}

export default function LocalProviderQuickConnect({
  engine,
  currentUrl,
  onApplyUrl,
  onScanConnected,
}: LocalProviderQuickConnectProps) {
  const browserEnv = useMemo(() => detectBrowserEnvironment(), []);
  const [setupTab, setSetupTab] = useState<'desktop' | 'tunnel'>(
    browserEnv.isMobile ? 'tunnel' : 'desktop',
  );
  const [scriptOs, setScriptOs] = useState<'windows' | 'unix'>(() => {
    if (typeof navigator !== 'undefined' && /Mac|Linux/i.test(navigator.userAgent || '')) {
      return /Windows/i.test(navigator.userAgent || '') ? 'windows' : 'unix';
    }
    return 'windows';
  });
  const [isScanning, setIsScanning] = useState(false);
  const [scanResult, setScanResult] = useState<LocalScanResult | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState<string | null>(null);

  const engineLabel = engine === 'lmstudio' ? 'LM Studio' : 'Ollama';
  const defaultPort = engine === 'lmstudio' ? 1234 : 11434;

  const launcherScript = useMemo(
    () => generateLocalLauncherScript(engine, scriptOs, defaultPort),
    [engine, scriptOs, defaultPort],
  );

  const triggerFeedback = (label: string) => {
    setCopiedFeedback(label);
    setTimeout(() => {
      setCopiedFeedback(prev => (prev === label ? null : prev));
    }, 2400);
  };

  const handleScanLocal = async () => {
    if (isScanning) return;
    setIsScanning(true);
    try {
      const result = await scanLocalServerEndpoints(engine, {
        customUrl: currentUrl,
      });
      setScanResult(result);
      if (result.status === 'connected' && result.workingUrl) {
        onApplyUrl(result.workingUrl, true);
        if (onScanConnected) {
          onScanConnected(result.workingUrl, result.models);
        }
      } else if (result.status === 'mixed_content') {
        setSetupTab('tunnel');
      }
    } finally {
      setIsScanning(false);
    }
  };

  const handleCopyCommand = async () => {
    try {
      await Clipboard.setStringAsync(launcherScript.tunnelCommand);
      triggerFeedback('Command copied');
    } catch {
      triggerFeedback('Copy failed');
    }
  };

  const handleDownloadScript = async () => {
    if (
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      typeof document !== 'undefined' &&
      typeof Blob !== 'undefined' &&
      typeof URL !== 'undefined'
    ) {
      try {
        const blob = new Blob([launcherScript.content], {
          type: 'text/plain;charset=utf-8',
        });
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = launcherScript.filename;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        triggerFeedback(`Downloaded ${launcherScript.filename}`);
        return;
      } catch {
        // fall through to clipboard fallback
      }
    }

    try {
      await Clipboard.setStringAsync(launcherScript.content);
      triggerFeedback(`Copied ${launcherScript.filename} script`);
    } catch {
      triggerFeedback('Could not export script');
    }
  };

  const desktopSteps =
    engine === 'lmstudio'
      ? [
          '1. Open LM Studio and switch to the Developer tab.',
          '2. In Server Settings, turn ON Enable CORS (Port 1234).',
          '3. Click Start Server, load a model, then tap Scan Local Server above.',
        ]
      : [
          '1. Start Ollama with OLLAMA_ORIGINS="*" (or enable Expose to network in Ollama Settings).',
          '2. Ensure at least one model is installed (e.g. ollama pull qwen2.5-coder:7b).',
          '3. Tap Scan Local Server above to auto-detect http://localhost:11434.',
        ];

  const browserHintText =
    browserEnv.isMobile
      ? 'Mobile browsers cannot reach localhost on your PC directly. Switch to Any Device / HTTPS Tunnel.'
      : browserEnv.browser === 'chrome' || browserEnv.browser === 'edge'
        ? 'Chrome / Edge 2026: click Allow if the browser shows a Local Network Access prompt.'
        : browserEnv.browser === 'firefox'
          ? 'Firefox: keep CORS enabled in your local server, or use Any Device / HTTPS Tunnel.'
          : 'Same-PC browsers require CORS enabled; for phones or tablets use Any Device / HTTPS Tunnel.';

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerTextWrap}>
          <Text style={styles.title}>{engineLabel} Quick-Connect</Text>
          <Text style={styles.subtitle}>
            Zero account setup · Connects directly to your own machine
          </Text>
        </View>
        <TouchableOpacity
          onPress={handleScanLocal}
          disabled={isScanning}
          style={[styles.scanButton, isScanning && styles.scanButtonDisabled]}
          activeOpacity={0.8}
        >
          {isScanning ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Radar size={14} color="#FFFFFF" />
          )}
          <Text style={styles.scanButtonText}>
            {isScanning ? 'Scanning...' : 'Scan Local Server'}
          </Text>
        </TouchableOpacity>
      </View>

      {scanResult && (
        <View
          style={[
            styles.statusBox,
            scanResult.status === 'connected'
              ? styles.statusBoxOk
              : styles.statusBoxWarn,
          ]}
        >
          <Text
            style={[
              styles.statusHeadline,
              scanResult.status === 'connected'
                ? styles.statusTextOk
                : styles.statusTextWarn,
            ]}
          >
            {scanResult.message}
          </Text>
          <Text style={styles.statusNextStep}>{scanResult.nextStep}</Text>
        </View>
      )}

      <View style={styles.tabRow}>
        <TouchableOpacity
          onPress={() => setSetupTab('desktop')}
          style={[styles.tabItem, setupTab === 'desktop' && styles.tabItemActive]}
          activeOpacity={0.75}
        >
          <Laptop
            size={13}
            color={setupTab === 'desktop' ? IDE.text : IDE.muted}
          />
          <Text
            style={[
              styles.tabLabel,
              setupTab === 'desktop' && styles.tabLabelActive,
            ]}
          >
            Desktop Same PC
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setSetupTab('tunnel')}
          style={[styles.tabItem, setupTab === 'tunnel' && styles.tabItemActive]}
          activeOpacity={0.75}
        >
          <Globe
            size={13}
            color={setupTab === 'tunnel' ? IDE.text : IDE.muted}
          />
          <Text
            style={[
              styles.tabLabel,
              setupTab === 'tunnel' && styles.tabLabelActive,
            ]}
          >
            Any Device / HTTPS Tunnel
          </Text>
        </TouchableOpacity>
      </View>

      {setupTab === 'desktop' ? (
        <View style={styles.tabBody}>
          {desktopSteps.map((step, idx) => (
            <Text key={idx} style={styles.stepText}>
              {step}
            </Text>
          ))}
          <Text style={styles.metaHint}>{browserHintText}</Text>
        </View>
      ) : (
        <View style={styles.tabBody}>
          <Text style={styles.stepText}>
            Works on phones, tablets, Safari, and strict corporate browsers via a free temporary HTTPS URL.
          </Text>

          <View style={styles.osRow}>
            <Text style={styles.osLabel}>Your PC:</Text>
            <TouchableOpacity
              onPress={() => setScriptOs('windows')}
              style={[
                styles.osButton,
                scriptOs === 'windows' && styles.osButtonActive,
              ]}
              activeOpacity={0.75}
            >
              <Text
                style={[
                  styles.osButtonText,
                  scriptOs === 'windows' && styles.osButtonTextActive,
                ]}
              >
                Windows (.bat)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setScriptOs('unix')}
              style={[
                styles.osButton,
                scriptOs === 'unix' && styles.osButtonActive,
              ]}
              activeOpacity={0.75}
            >
              <Text
                style={[
                  styles.osButtonText,
                  scriptOs === 'unix' && styles.osButtonTextActive,
                ]}
              >
                macOS / Linux (.sh)
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.commandBox}>
            <Text style={styles.commandText} selectable>
              {launcherScript.tunnelCommand}
            </Text>
          </View>

          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={handleCopyCommand}
              style={styles.secondaryButton}
              activeOpacity={0.8}
            >
              {copiedFeedback === 'Command copied' ? (
                <Check size={14} color={IDE.accent} />
              ) : (
                <Copy size={14} color={IDE.textSecondary} />
              )}
              <Text style={styles.secondaryButtonText}>Copy Command</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleDownloadScript}
              style={styles.secondaryButton}
              activeOpacity={0.8}
            >
              <Download size={14} color={IDE.primary} />
              <Text style={[styles.secondaryButtonText, { color: IDE.primary }]}>
                Download {scriptOs === 'windows' ? '.bat' : '.sh'} Starter
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.metaHint}>
            {copiedFeedback
              ? `${copiedFeedback} · ${launcherScript.instructions}`
              : 'Tip: Paste the printed https://*.trycloudflare.com URL (or even the whole terminal line) into the URL field above — Dev0 extracts it automatically.'}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 10,
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 8,
    padding: 12,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 180,
    gap: 2,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: IDE.text,
  },
  subtitle: {
    fontSize: 11,
    color: IDE.muted,
  },
  scanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 7,
    backgroundColor: IDE.primary,
  },
  scanButtonDisabled: {
    opacity: 0.65,
  },
  scanButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  statusBox: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 3,
  },
  statusBoxOk: {
    backgroundColor: IDE.accent + '14',
    borderColor: IDE.accent + '55',
  },
  statusBoxWarn: {
    backgroundColor: IDE.warning + '14',
    borderColor: IDE.warning + '55',
  },
  statusHeadline: {
    fontSize: 12,
    fontWeight: '700',
  },
  statusTextOk: {
    color: IDE.accent,
  },
  statusTextWarn: {
    color: IDE.warning,
  },
  statusNextStep: {
    fontSize: 11,
    color: IDE.textSecondary,
    lineHeight: 16,
  },
  tabRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: IDE.border,
    gap: 16,
  },
  tabItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingVertical: 8,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabItemActive: {
    borderBottomColor: IDE.primary,
  },
  tabLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: IDE.muted,
  },
  tabLabelActive: {
    color: IDE.text,
  },
  tabBody: {
    gap: 8,
    paddingTop: 2,
  },
  stepText: {
    fontSize: 12,
    color: IDE.textSecondary,
    lineHeight: 18,
  },
  metaHint: {
    fontSize: 11,
    color: IDE.muted,
    lineHeight: 16,
  },
  osRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  osLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: IDE.muted,
  },
  osButton: {
    minHeight: 34,
    paddingHorizontal: 10,
    justifyContent: 'center',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: IDE.border,
    backgroundColor: IDE.surface,
  },
  osButtonActive: {
    borderColor: IDE.primary,
    backgroundColor: IDE.primary + '1A',
  },
  osButtonText: {
    fontSize: 11,
    fontWeight: '600',
    color: IDE.textSecondary,
  },
  osButtonTextActive: {
    color: IDE.primary,
  },
  commandBox: {
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  commandText: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: IDE.text,
    lineHeight: 16,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  secondaryButton: {
    flex: 1,
    minWidth: 140,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: IDE.border,
    backgroundColor: IDE.surface,
  },
  secondaryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: IDE.text,
  },
});
