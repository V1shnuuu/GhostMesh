/**
 * Hashing helpers shared by the live and simulated paths.
 *
 * The Compact circuits take `Bytes<32>`, so everything that reaches the ledger is
 * a raw 32-byte digest. The hex form exists only for display and for the local
 * credential index.
 */

/** SHA-256 of a UTF-8 string, as the 32 raw bytes a circuit argument expects. */
export async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return new Uint8Array(digest);
}

/** SHA-256 of a UTF-8 string, hex-encoded for display. */
export async function sha256Hex(value: string): Promise<string> {
  return toHex(await sha256Bytes(value));
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export function fromHex(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/, '');
  if (clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) {
    throw new Error('Expected a hex-encoded string.');
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Canonical credential hash. Fixing the field order here matters: the hash is the
 * ledger's only handle on the credential, so issuer and verifier have to derive it
 * the same way from the same inputs.
 */
export function credentialPreimage(input: {
  credentialId: string;
  issuer: string;
  name: string;
}): string {
  return `ciphernet:v1:${input.credentialId}:${input.issuer}:${input.name}`;
}
