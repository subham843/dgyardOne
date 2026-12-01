import * as ImageManipulator from 'expo-image-manipulator';

export interface CompressedPhoto {
  uri: string;
  width: number;
  height: number;
  base64DataUri: string | null;
}

/**
 * Compresses attendance check-in/check-out selfies to ~25-45 KB WebP before upload.
 */
export async function compressAttendancePhoto(localUri: string): Promise<CompressedPhoto> {
  const result = await ImageManipulator.manipulateAsync(
    localUri,
    [{ resize: { width: 480 } }],
    {
      compress: 0.55,
      format: ImageManipulator.SaveFormat.WEBP,
      base64: true,
    },
  );
  return {
    uri: result.uri,
    width: result.width,
    height: result.height,
    base64DataUri: result.base64 ? `data:image/webp;base64,${result.base64}` : null,
  };
}
