import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { UserCheck, Copy, Check, AlertCircle, LogOut, Fingerprint } from 'lucide-react-native';
import { IDE } from '@/constants/colors';
import {
  GovernanceUser,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  validateUsername,
} from '@/utils/free-ai-pool';

interface UsernameSetupModalProps {
  visible: boolean;
  user: GovernanceUser | null;
  onSaveUsername: (
    username: string,
  ) => Promise<{ success: boolean; message: string; username?: string }>;
  onSignOut?: () => Promise<void>;
}

export const UsernameSetupModal: React.FC<UsernameSetupModalProps> = ({
  visible,
  user,
  onSaveUsername,
  onSignOut,
}) => {
  const [draft, setDraft] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<boolean>(false);

  useEffect(() => {
    if (visible) {
      setDraft(user?.username || '');
      setErrorMsg(null);
      setIsSaving(false);
      setCopiedId(false);
    }
  }, [visible, user?.id, user?.username]);

  if (!visible || !user) return null;

  const trimmedLen = draft.trim().replace(/\s+/g, ' ').length;
  const validation = validateUsername(draft);

  const handleCopyUserId = async () => {
    try {
      await Clipboard.setStringAsync(user.id);
    } catch {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(user.id).catch(() => {});
      }
    }
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleSubmit = async () => {
    if (isSaving) return;
    const check = validateUsername(draft);
    if (!check.valid) {
      setErrorMsg(check.error || 'Please choose a valid username.');
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const res = await onSaveUsername(check.normalized);
      if (!res.success) {
        setErrorMsg(res.message || 'Could not save username. Please try again.');
      }
    } catch {
      setErrorMsg('Unexpected error while saving username. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const roleLabel =
    user.role === 'owner' ? 'OWNER' : user.role === 'admin' ? 'ADMIN' : 'MEMBER';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.iconCircle}>
              <UserCheck size={20} color={IDE.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Choose Your Username</Text>
              <Text style={styles.subtitle}>
                Your email address is never shown as your name. Pick any display name — you can change it anytime in Account settings.
              </Text>
            </View>
          </View>

          {/* Permanent Unique User ID Banner */}
          <View style={styles.uidBox}>
            <View style={styles.uidHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Fingerprint size={14} color={IDE.primary} />
                <Text style={styles.uidLabel}>Your Permanent Unique User ID</Text>
              </View>
              <View style={styles.rolePill}>
                <Text style={styles.rolePillText}>{roleLabel}</Text>
              </View>
            </View>
            <View style={styles.uidValueRow}>
              <Text style={styles.uidValue} numberOfLines={1} selectable>
                {user.id}
              </Text>
              <TouchableOpacity
                style={styles.copyBtn}
                onPress={handleCopyUserId}
                activeOpacity={0.75}
              >
                {copiedId ? (
                  <Check size={13} color={IDE.accent} />
                ) : (
                  <Copy size={13} color={IDE.textSecondary} />
                )}
                <Text style={[styles.copyBtnText, copiedId && { color: IDE.accent }]}>
                  {copiedId ? 'Copied' : 'Copy ID'}
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.uidHint}>
              Your projects, shared keys, and permissions stay linked to this unique ID even if you rename yourself later.
            </Text>
          </View>

          {/* Username Input */}
          <View style={styles.inputHeaderRow}>
            <Text style={styles.inputLabel}>Display Username</Text>
            <Text
              style={[
                styles.charCounter,
                trimmedLen > USERNAME_MAX_LENGTH && { color: IDE.danger },
              ]}
            >
              {trimmedLen} / {USERNAME_MAX_LENGTH}
            </Text>
          </View>
          <TextInput
            style={[
              styles.input,
              errorMsg ? { borderColor: IDE.danger } : validation.valid ? { borderColor: IDE.accent } : null,
            ]}
            value={draft}
            onChangeText={val => {
              setDraft(val);
              if (errorMsg) setErrorMsg(null);
            }}
            placeholder="e.g. Jonas, AlexDev, PixelBuilder..."
            placeholderTextColor={IDE.muted}
            maxLength={USERNAME_MAX_LENGTH + 4}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={handleSubmit}
            editable={!isSaving}
          />
          <Text style={styles.rulesText}>
            {USERNAME_MIN_LENGTH}–{USERNAME_MAX_LENGTH} characters (letters, numbers, spaces, ., _, -). No email addresses.
          </Text>

          {errorMsg && (
            <View style={styles.errorBox}>
              <AlertCircle size={14} color={IDE.danger} />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}

          {/* Actions */}
          <View style={styles.footerRow}>
            {onSignOut && (
              <TouchableOpacity
                style={styles.signOutBtn}
                onPress={() => void onSignOut()}
                disabled={isSaving}
              >
                <LogOut size={14} color={IDE.muted} />
                <Text style={styles.signOutText}>Sign Out</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[
                styles.saveBtn,
                (!validation.valid || isSaving) && styles.saveBtnDisabled,
              ]}
              onPress={handleSubmit}
              disabled={!validation.valid || isSaving}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#000" />
              ) : (
                <UserCheck size={15} color="#000" />
              )}
              <Text style={styles.saveBtnText}>
                {isSaving ? 'Saving...' : 'Save Username & Continue'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: IDE.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: IDE.border,
    padding: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 16,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: IDE.accent + '18',
    borderWidth: 1,
    borderColor: IDE.accent + '45',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: IDE.text,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 12,
    color: IDE.muted,
    lineHeight: 17,
  },
  uidBox: {
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
  },
  uidHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  uidLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: IDE.textSecondary,
  },
  rolePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: IDE.primary + '25',
    borderWidth: 1,
    borderColor: IDE.primary + '55',
  },
  rolePillText: {
    fontSize: 10,
    fontWeight: '700',
    color: IDE.primary,
  },
  uidValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  uidValue: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'monospace',
    color: IDE.text,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
  },
  copyBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: IDE.textSecondary,
  },
  uidHint: {
    fontSize: 11,
    color: IDE.muted,
    marginTop: 8,
    lineHeight: 15,
  },
  inputHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: IDE.text,
  },
  charCounter: {
    fontSize: 11,
    color: IDE.muted,
    fontVariant: ['tabular-nums'],
  },
  input: {
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: IDE.text,
  },
  rulesText: {
    fontSize: 11,
    color: IDE.muted,
    marginTop: 6,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: IDE.danger + '18',
    borderWidth: 1,
    borderColor: IDE.danger + '55',
    borderRadius: 8,
    padding: 10,
    marginTop: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: IDE.danger,
    fontWeight: '600',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 18,
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: IDE.border,
    backgroundColor: IDE.bg,
  },
  signOutText: {
    fontSize: 12,
    fontWeight: '600',
    color: IDE.muted,
  },
  saveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: IDE.accent,
  },
  saveBtnDisabled: {
    opacity: 0.45,
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#000',
  },
});

export default UsernameSetupModal;
