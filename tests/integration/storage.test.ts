/**
 * SPEC 7.2 and B-6: selfies sit in a private bucket. You upload into your
 * own folder, and a face is readable by a crew-mate or an open invitee and
 * nobody else.
 */
import { describe, expect, it } from 'vitest';

import { ANSWERS, admin, makeAccount, makeCrew, openInviteAs } from './helpers/stack';

const BUCKET = 'selfies';

// A one-pixel JPEG is enough: these tests are about who may write, not
// about what the bytes are.
const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x03, 0x02, 0x02, 0x02, 0x02, 0x02, 0x03, 0xff, 0xd9,
]);

describe('the selfies bucket', () => {
  it('an account can upload into its own folder', async () => {
    const person = await makeAccount();

    const { error } = await person.client.storage
      .from(BUCKET)
      .upload(`${person.userId}/selfie.jpg`, JPEG, {
        contentType: 'image/jpeg',
        upsert: true,
      });

    expect(error).toBeNull();
  });

  it('an account cannot upload into another account\'s folder', async () => {
    const a = await makeAccount();
    const b = await makeAccount();

    const { error } = await a.client.storage
      .from(BUCKET)
      .upload(`${b.userId}/selfie.jpg`, JPEG, { contentType: 'image/jpeg', upsert: true });

    expect(error).not.toBeNull();
  });

  it('an account cannot upload outside any folder', async () => {
    const a = await makeAccount();

    const { error } = await a.client.storage
      .from(BUCKET)
      .upload('selfie.jpg', JPEG, { contentType: 'image/jpeg', upsert: true });

    expect(error).not.toBeNull();
  });

  it('an account cannot overwrite a crew-mate\'s selfie', async () => {
    const owner = await makeAccount('Tyler', 'Stewart');
    const member = await makeAccount('Dan', 'Mills');
    const { code } = await makeCrew({ ownerId: owner.userId });

    const opening = await openInviteAs(member, code);
    await member.client.rpc('join_crew', { p_opening_id: opening.opening_id, ...ANSWERS });

    await owner.client.storage
      .from(BUCKET)
      .upload(`${owner.userId}/selfie.jpg`, JPEG, { contentType: 'image/jpeg', upsert: true });

    // Being in the same crew lets you see a face, never replace one.
    const { error } = await member.client.storage
      .from(BUCKET)
      .upload(`${owner.userId}/selfie.jpg`, JPEG, { contentType: 'image/jpeg', upsert: true });

    expect(error).not.toBeNull();
  });

  it('B-6: a stranger holding the exact path cannot read the selfie', async () => {
    const owner = await makeAccount();
    const stranger = await makeAccount();
    const path = `${owner.userId}/selfie.jpg`;

    await owner.client.storage
      .from(BUCKET)
      .upload(path, JPEG, { contentType: 'image/jpeg', upsert: true });

    const { data, error } = await stranger.client.storage.from(BUCKET).download(path);
    expect(error !== null || data === null).toBe(true);
  });

  it('the bucket is private, so nothing is readable without a signed URL', async () => {
    const { data } = await admin.storage.getBucket(BUCKET);
    expect(data?.public).toBe(false);
  });
});
