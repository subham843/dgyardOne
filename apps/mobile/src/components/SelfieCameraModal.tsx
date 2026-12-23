import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Camera, CameraView } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { COLORS, RADIUS, SHADOWS } from '../lib/theme';

export type SelfieCaptureMode = 'CHECK_IN' | 'CHECK_OUT';

interface PendingSelfieRequest {
  mode: SelfieCaptureMode;
  resolve: (uri: string | null) => void;
  reject: (err: Error) => void;
}

type HostListener = (req: PendingSelfieRequest | null) => void;

let activeHostListener: HostListener | null = null;
let activeRequest: PendingSelfieRequest | null = null;

/**
 * Opens the in-app front camera overlay (CameraX / AVFoundation) without leaving MainActivity.
 * Prevents Android 14 background process kills and singleTask external camera intent crashes.
 */
export function requestInAppSelfie(mode: SelfieCaptureMode): Promise<string | null> {
  if (!activeHostListener) {
    return Promise.reject(new Error('Selfie camera host is not mounted.'));
  }
  if (activeRequest) {
    activeRequest.resolve(null);
    activeRequest = null;
  }
  return new Promise<string | null>((resolve, reject) => {
    const req: PendingSelfieRequest = { mode, resolve, reject };
    activeRequest = req;
    activeHostListener?.(req);
  });
}

export function InAppSelfieCameraHost({
  onOpenChange,
}: {
  onOpenChange?: (open: boolean) => void;
}) {
  const cameraRef = useRef<CameraView | null>(null);
  const [request, setRequest] = useState<PendingSelfieRequest | null>(null);
  const [hasPermission, setHasPermission] = useState<boolean>(false);
  const [checkingPerm, setCheckingPerm] = useState<boolean>(false);
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [capturing, setCapturing] = useState<boolean>(false);
  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const [mountError, setMountError] = useState<string | null>(null);

  const closeWith = useCallback(
    (uri: string | null, err?: Error) => {
      const curr = activeRequest;
      activeRequest = null;
      setRequest(null);
      setCapturedUri(null);
      setCameraReady(false);
      setCapturing(false);
      setMountError(null);
      onOpenChange?.(false);
      if (curr) {
        if (err) curr.reject(err);
        else curr.resolve(uri);
      }
    },
    [onOpenChange],
  );

  useEffect(() => {
    const listener: HostListener = (nextReq) => {
      setRequest(nextReq);
      setCapturedUri(null);
      setCameraReady(false);
      setMountError(null);
      onOpenChange?.(Boolean(nextReq));
      if (!nextReq) return;

      setCheckingPerm(true);
      void (async () => {
        try {
          const perm = await Camera.requestCameraPermissionsAsync();
          if (!perm.granted) {
            closeWith(null, new Error('Camera permission is required for selfie attendance.'));
            return;
          }
          setHasPermission(true);
        } catch (err) {
          closeWith(
            null,
            err instanceof Error ? err : new Error('Unable to access camera permission.'),
          );
        } finally {
          setCheckingPerm(false);
        }
      })();
    };
    activeHostListener = listener;
    return () => {
      if (activeHostListener === listener) {
        activeHostListener = null;
      }
    };
  }, [closeWith, onOpenChange]);

  useEffect(() => {
    if (!request) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeWith(null);
      return true;
    });
    return () => sub.remove();
  }, [request, closeWith]);

  const handleCapture = async () => {
    if (!cameraRef.current || capturing || !cameraReady) return;
    setCapturing(true);
    setMountError(null);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.72,
        skipProcessing: false,
        shutterSound: false,
      });
      if (!photo?.uri) {
        setMountError('Could not capture photo frame. Please try again.');
        return;
      }
      setCapturedUri(photo.uri);
    } catch (err) {
      setMountError(err instanceof Error ? err.message : 'Camera capture failed. Please retry.');
    } finally {
      setCapturing(false);
    }
  };

  const handleSystemFallback = async () => {
    setCapturing(true);
    setMountError(null);
    try {
      const camPerm = await ImagePicker.requestCameraPermissionsAsync();
      if (camPerm.status !== 'granted') {
        closeWith(null, new Error('Camera permission is required for selfie attendance.'));
        return;
      }
      const shot = await ImagePicker.launchCameraAsync({
        cameraType: ImagePicker.CameraType.front,
        mediaTypes: ['images'],
        quality: 0.5,
        allowsEditing: false,
      });
      if (shot.canceled || !shot.assets?.[0]?.uri) {
        closeWith(null);
        return;
      }
      closeWith(shot.assets[0].uri);
    } catch (err) {
      setMountError(err instanceof Error ? err.message : 'System camera failed.');
    } finally {
      setCapturing(false);
    }
  };

  if (!request) return null;

  const isCheckIn = request.mode === 'CHECK_IN';

  return (
    <View style={styles.overlay} pointerEvents="auto">
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => closeWith(null)}
          style={styles.cancelChip}
          disabled={capturing}
        >
          <Text style={styles.cancelChipTxt}>Cancel</Text>
        </TouchableOpacity>
        <View
          style={[
            styles.modeBadge,
            { backgroundColor: isCheckIn ? COLORS.primarySoft : COLORS.amberSoft },
          ]}
        >
          <Text
            style={[
              styles.modeBadgeTxt,
              { color: isCheckIn ? COLORS.primaryDark : COLORS.amber },
            ]}
          >
            {isCheckIn ? 'Duty Check-In Selfie' : 'Duty Check-Out Selfie'}
          </Text>
        </View>
        <View style={{ width: 64 }} />
      </View>

      <View style={styles.stageWrap}>
        {checkingPerm ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.statusTxt}>Starting front camera...</Text>
          </View>
        ) : capturedUri ? (
          <View style={styles.previewCard}>
            <Image source={{ uri: capturedUri }} style={styles.previewImage} resizeMode="cover" />
            <View style={styles.previewCaption}>
              <Text style={styles.previewTitle}>Selfie Ready</Text>
              <Text style={styles.previewSub}>
                Confirm your face is clearly visible before submitting attendance.
              </Text>
            </View>
          </View>
        ) : hasPermission && !mountError ? (
          <View style={styles.cameraFrame}>
            <CameraView
              ref={cameraRef}
              style={styles.cameraView}
              facing="front"
              mode="picture"
              mirror
              onCameraReady={() => setCameraReady(true)}
              onMountError={(ev) =>
                setMountError(ev?.message || 'Unable to start front camera preview.')
              }
            />
            {!cameraReady ? (
              <View style={styles.cameraLoadingMask}>
                <ActivityIndicator size="large" color="#FFFFFF" />
                <Text style={styles.cameraLoadingTxt}>Initializing Camera...</Text>
              </View>
            ) : (
              <View style={styles.guideOverlay} pointerEvents="none">
                <View style={styles.faceRing} />
                <Text style={styles.guideTxt}>Align your face inside the frame</Text>
              </View>
            )}
          </View>
        ) : (
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>Front Camera Unavailable</Text>
            <Text style={styles.errorBody}>
              {mountError || 'Camera preview could not be opened on this device.'}
            </Text>
            <TouchableOpacity
              onPress={() => void handleSystemFallback()}
              disabled={capturing}
              style={styles.fallbackBtn}
            >
              <Text style={styles.fallbackBtnTxt}>
                {capturing ? 'Opening Camera...' : 'Use System Camera'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {mountError && hasPermission && !capturedUri ? (
        <Text style={styles.inlineWarn}>{mountError}</Text>
      ) : null}

      <View style={styles.controlsBar}>
        {capturedUri ? (
          <View style={styles.confirmRow}>
            <TouchableOpacity
              onPress={() => {
                setCapturedUri(null);
                setCameraReady(false);
              }}
              style={styles.retakeBtn}
            >
              <Text style={styles.retakeBtnTxt}>Retake</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => closeWith(capturedUri)}
              style={[
                styles.confirmBtn,
                { backgroundColor: isCheckIn ? COLORS.emerald : COLORS.amber },
              ]}
            >
              <Text style={styles.confirmBtnTxt}>
                {isCheckIn ? 'Use Selfie & Check In' : 'Use Selfie & Check Out'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.shutterWrap}>
            <TouchableOpacity
              onPress={() => void handleCapture()}
              disabled={!cameraReady || capturing || Boolean(mountError)}
              activeOpacity={0.85}
              style={[
                styles.shutterOuter,
                (!cameraReady || capturing || Boolean(mountError)) && { opacity: 0.45 },
              ]}
            >
              <View style={styles.shutterInner}>
                {capturing ? <ActivityIndicator color="#FFFFFF" /> : null}
              </View>
            </TouchableOpacity>
            <Text style={styles.shutterHint}>
              {capturing
                ? 'Capturing selfie...'
                : cameraReady
                  ? 'Tap to capture selfie'
                  : 'Preparing lens...'}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const TOP_PAD = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 10 : 48;

const ABS_FILL = {
  position: 'absolute' as const,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};

const styles = StyleSheet.create({
  overlay: {
    ...ABS_FILL,
    zIndex: 9999,
    elevation: 99,
    backgroundColor: '#F8F7F4',
    paddingTop: TOP_PAD,
    paddingHorizontal: 18,
    paddingBottom: 28,
    justifyContent: 'space-between',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cancelChip: {
    minWidth: 64,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
  },
  cancelChipTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  modeBadge: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    ...SHADOWS.card,
  },
  modeBadgeTxt: {
    fontSize: 12,
    fontWeight: '800',
  },
  stageWrap: {
    flex: 1,
    marginVertical: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  centerBox: {
    alignItems: 'center',
    gap: 12,
  },
  statusTxt: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.muted,
  },
  cameraFrame: {
    width: '100%',
    flex: 1,
    maxHeight: 520,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    ...SHADOWS.floating,
  },
  cameraView: {
    flex: 1,
    width: '100%',
  },
  cameraLoadingMask: {
    ...ABS_FILL,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  cameraLoadingTxt: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  guideOverlay: {
    ...ABS_FILL,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 20,
  },
  faceRing: {
    width: 220,
    height: 270,
    borderRadius: 135,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.78)',
    borderStyle: 'dashed',
  },
  guideTxt: {
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  previewCard: {
    width: '100%',
    flex: 1,
    maxHeight: 520,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FFFFFF',
    ...SHADOWS.floating,
  },
  previewImage: {
    flex: 1,
    width: '100%',
  },
  previewCaption: {
    padding: 16,
    backgroundColor: '#FFFFFF',
  },
  previewTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.text,
  },
  previewSub: {
    fontSize: 12,
    color: COLORS.muted,
    marginTop: 3,
  },
  errorCard: {
    width: '100%',
    padding: 22,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    gap: 10,
    ...SHADOWS.card,
  },
  errorTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.rose,
  },
  errorBody: {
    fontSize: 13,
    color: COLORS.muted,
    textAlign: 'center',
    lineHeight: 19,
  },
  fallbackBtn: {
    marginTop: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: RADIUS.md,
  },
  fallbackBtnTxt: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  inlineWarn: {
    textAlign: 'center',
    color: COLORS.rose,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  controlsBar: {
    minHeight: 84,
    justifyContent: 'center',
  },
  shutterWrap: {
    alignItems: 'center',
    gap: 8,
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: COLORS.primary,
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    ...SHADOWS.card,
  },
  shutterInner: {
    width: '100%',
    height: '100%',
    borderRadius: 32,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterHint: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  confirmRow: {
    flexDirection: 'row',
    gap: 12,
  },
  retakeBtn: {
    flex: 1,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: '#FFFFFF',
    paddingVertical: 14,
    alignItems: 'center',
  },
  retakeBtnTxt: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  confirmBtn: {
    flex: 2,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
    ...SHADOWS.card,
  },
  confirmBtnTxt: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
