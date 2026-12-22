import { Alert } from 'react-native';
import * as Location from 'expo-location';

/**
 * Shows a prominent in-app disclosure before triggering the Android OS location permission
 * dialog for the first time, satisfying Google Play's User Data location disclosure policy.
 */
export async function requestForegroundLocationWithDisclosure(
  purposeText: string,
): Promise<boolean> {
  const existing = await Location.getForegroundPermissionsAsync();
  if (existing.status === 'granted') {
    return true;
  }

  const consented = await new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    Alert.alert(
      'Location Access Notice',
      `D.G.Yard One collects your foreground GPS location ${purposeText}. Your location is only used within your authorized company workspace and is never shared with third-party advertisers.`,
      [
        { text: 'Not Now', style: 'cancel', onPress: () => finish(false) },
        { text: 'Continue', onPress: () => finish(true) },
      ],
      { cancelable: true, onDismiss: () => finish(false) },
    );
  });

  if (!consented) {
    return false;
  }

  const requested = await Location.requestForegroundPermissionsAsync();
  return requested.status === 'granted';
}
