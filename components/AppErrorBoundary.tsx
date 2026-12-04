import React from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react-native';
import { IDE } from '@/constants/colors';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  showDetails: boolean;
  isResetting: boolean;
}

/**
 * Root Crash-Recovery Error Boundary
 *
 * Ensures that an unexpected runtime error or corrupted persisted browser state
 * never leaves a public visitor stuck on a blank screen.
 */
export default class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      showDetails: false,
      isResetting: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: String(error?.message || error || 'Unexpected application error').slice(
        0,
        400,
      ),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[AppErrorBoundary] Uncaught render error:', error?.message, info?.componentStack);
  }

  private handleReload = () => {
    this.setState({ hasError: false, errorMessage: '', showDetails: false });
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location) {
      try {
        window.location.reload();
      } catch {
        // state reset above already attempts re-render
      }
    }
  };

  private handleResetLocalState = async () => {
    if (this.state.isResetting) return;
    this.setState({ isResetting: true });
    try {
      await AsyncStorage.clear();
    } catch {
      // ignore storage clear error
    }
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage?.clear();
        window.sessionStorage?.clear();
      } catch {
        // ignore storage clear error
      }
      try {
        window.location.reload();
        return;
      } catch {
        // fallback to React state reset
      }
    }
    this.setState({
      hasError: false,
      errorMessage: '',
      showDetails: false,
      isResetting: false,
    });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <View style={styles.root}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.panel}>
            <View style={styles.iconRow}>
              <AlertTriangle size={22} color={IDE.warning} />
              <Text style={styles.title}>Workspace Interrupted</Text>
            </View>
            <Text style={styles.description}>
              An unexpected error occurred in the interface. Reloading usually resolves it immediately. If the error repeats, clearing cached browser state will restore a clean session.
            </Text>

            <TouchableOpacity
              onPress={() => this.setState(prev => ({ showDetails: !prev.showDetails }))}
              style={styles.detailsToggle}
              activeOpacity={0.75}
            >
              <Text style={styles.detailsToggleText}>
                {this.state.showDetails ? 'Hide technical details' : 'Show technical details'}
              </Text>
            </TouchableOpacity>

            {this.state.showDetails && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText} selectable>
                  {this.state.errorMessage || 'Unknown error'}
                </Text>
              </View>
            )}

            <View style={styles.actions}>
              <TouchableOpacity
                onPress={this.handleReload}
                style={styles.primaryBtn}
                activeOpacity={0.8}
              >
                <RotateCcw size={15} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Reload App</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={this.handleResetLocalState}
                disabled={this.state.isResetting}
                style={styles.dangerBtn}
                activeOpacity={0.8}
              >
                <Trash2 size={15} color={IDE.danger} />
                <Text style={styles.dangerBtnText}>
                  {this.state.isResetting ? 'Clearing...' : 'Reset Local Storage & Reload'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: IDE.bg,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  panel: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: IDE.surface,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 10,
    padding: 20,
    gap: 14,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: IDE.text,
  },
  description: {
    fontSize: 13,
    lineHeight: 20,
    color: IDE.textSecondary,
  },
  detailsToggle: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  detailsToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: IDE.primary,
  },
  errorBox: {
    backgroundColor: IDE.bg,
    borderWidth: 1,
    borderColor: IDE.border,
    borderRadius: 6,
    padding: 10,
  },
  errorText: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: IDE.warning,
    lineHeight: 16,
  },
  actions: {
    gap: 10,
    marginTop: 4,
  },
  primaryBtn: {
    minHeight: 44,
    borderRadius: 8,
    backgroundColor: IDE.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  dangerBtn: {
    minHeight: 44,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: IDE.danger + '66',
    backgroundColor: IDE.bg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  dangerBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: IDE.danger,
  },
});
