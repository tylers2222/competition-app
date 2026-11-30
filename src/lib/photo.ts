/**
 * Screen P's selfie: take or choose one, then make it the square JPEG the
 * account stores.
 *
 * SPEC screen P, Stores: "a square JPEG of at most 512 x 512 pixels, with no
 * location or other photo data".
 */
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export const SELFIE_SIZE = 512;
const JPEG_QUALITY = 0.8;

export type PickOutcome =
  | { kind: 'picked'; uri: string }
  | { kind: 'cancelled' }
  /** SP-3: camera access is off, so the screen says so and offers the picker. */
  | { kind: 'camera-denied' };

/** SP-2: the front camera, because this is a selfie. */
export async function takeSelfie(): Promise<PickOutcome> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();

  if (!permission.granted) return { kind: 'camera-denied' };

  const result = await ImagePicker.launchCameraAsync({
    cameraType: ImagePicker.CameraType.front,
    mediaTypes: ['images'],
    // iOS's own crop box is square, which is the shape this screen wants.
    allowsEditing: true,
    quality: 1,
    exif: false,
  });

  return result.canceled ? { kind: 'cancelled' } : { kind: 'picked', uri: result.assets[0]!.uri };
}

/**
 * SP-4: iPhone's photo picker. It needs no permission request, because the
 * system picker hands back only the one photo the person chose. That is why
 * the app never asks for access to the whole photo library.
 */
export async function chooseSelfie(): Promise<PickOutcome> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    quality: 1,
    exif: false,
  });

  return result.canceled ? { kind: 'cancelled' } : { kind: 'picked', uri: result.assets[0]!.uri };
}

/**
 * SP-5: cropped to a square and centred, then 512 x 512 JPEG bytes.
 *
 * Two passes. The first decodes the image and reports its true size, which
 * the picker's own width and height cannot be trusted for: they are
 * documented as possibly 0, and on iOS the decode applies the orientation
 * fix, so an EXIF-rotated photo's real pixel grid can be the transpose of
 * what the picker reported. A wrong source size turns a centred square into
 * an off-centre or out-of-bounds crop.
 *
 * The result carries no location or other photo data because both platforms
 * re-encode from a bare pixel buffer: there is no metadata container to copy
 * forward. expo-image-manipulator has no option to strip or keep metadata,
 * so this is a property of the re-encode and not a setting.
 */
export async function toSquareJpeg(uri: string): Promise<Uint8Array> {
  // maxWidth/maxHeight downsample during decode, which keeps a 48 megapixel
  // photo from peaking the app's memory before it is shrunk.
  const decoded = await ImageManipulator.manipulate(uri, {
    maxWidth: 2048,
    maxHeight: 2048,
  }).renderAsync();

  const side = Math.min(decoded.width, decoded.height);
  const originX = Math.floor((decoded.width - side) / 2);
  const originY = Math.floor((decoded.height - side) / 2);

  const square = await ImageManipulator.manipulate(decoded)
    .crop({ originX, originY, width: side, height: side })
    .resize({ width: SELFIE_SIZE, height: SELFIE_SIZE })
    .renderAsync();

  const saved = await square.saveAsync({
    format: SaveFormat.JPEG,
    compress: JPEG_QUALITY,
    base64: true,
  });

  if (!saved.base64) throw new Error('the image could not be encoded');

  return decodeBase64(saved.base64);
}

// --------------------------------------------------------- task proof

/** J1.4's proof photo: the back camera, and no square crop. */
export const PROOF_SIZE = 1280;

export async function takeProofPhoto(): Promise<PickOutcome> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();

  if (!permission.granted) return { kind: 'camera-denied' };

  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 1,
    exif: false,
  });

  return result.canceled ? { kind: 'cancelled' } : { kind: 'picked', uri: result.assets[0]!.uri };
}

/** A photo or a screenshot already on the phone, through the system picker. */
export async function chooseProofPhoto(): Promise<PickOutcome> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 1,
    exif: false,
  });

  return result.canceled ? { kind: 'cancelled' } : { kind: 'picked', uri: result.assets[0]!.uri };
}

/**
 * Proof bytes: the picture's own shape, at most 1280 on its long side.
 *
 * A screenshot of a pull request has to stay readable, so this does not
 * crop. As with a selfie, the re-encode leaves the location and the rest of
 * the photo data behind, because both platforms encode from a bare pixel
 * buffer with no metadata container to copy forward.
 */
export async function toProofJpeg(uri: string): Promise<Uint8Array> {
  const rendered = await ImageManipulator.manipulate(uri, {
    maxWidth: PROOF_SIZE,
    maxHeight: PROOF_SIZE,
  }).renderAsync();

  const saved = await rendered.saveAsync({
    format: SaveFormat.JPEG,
    compress: JPEG_QUALITY,
    base64: true,
  });

  if (!saved.base64) throw new Error('the image could not be encoded');

  return decodeBase64(saved.base64);
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Written out rather than calling `atob`, which React Native 0.88 does not
 * polyfill. Relying on the engine to provide it would fail only on a device,
 * at the one moment the person is waiting for their photo to save.
 */
function decodeBase64(input: string): Uint8Array {
  const data = input.replace(/[^A-Za-z0-9+/]/g, '');
  const bytes = new Uint8Array(Math.floor((data.length * 3) / 4));

  let byteIndex = 0;
  let buffer = 0;
  let bitsInBuffer = 0;

  for (const character of data) {
    const value = BASE64_ALPHABET.indexOf(character);

    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bitsInBuffer += 6;

    if (bitsInBuffer >= 8) {
      bitsInBuffer -= 8;
      bytes[byteIndex++] = (buffer >> bitsInBuffer) & 0xff;
    }
  }

  return bytes.subarray(0, byteIndex);
}
