import { bcs } from '@mysten/sui/bcs';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Transaction } from '@mysten/sui/transactions';
import { normalizeSuiAddress, toHex } from '@mysten/sui/utils';
import type { SealClient } from '@mysten/seal';
import type { Deployment } from './deployment.ts';

/** Seal key servers on testnet that anyone may use, each run by somebody else. */
const SERVERS = [
  '0x73d05d62c18d9374e3ea529e8e0ed6161da1a141a94d3f76ae3fe4e99356db75', // Mysten Labs
  '0x6068c0acb197dddbacd4746a9de7f025b2ed5a5b6c1b1ab44dade4426d141da2', // Ruby Nodes
  '0x39cef09b24b667bc6ed54f7159d82352fe2d5dd97ca9a5beaa1d21aa774f25a2', // H2O Nodes
  '0x3c93ec1474454e1b47cf485a4e5361a5878d722b9492daf10ef626a76adc3dad', // Natsai
];
/** So many of them have to agree that the moment has come. */
const NEEDED = 2;

export type Lock = {
  opensAt: number;
  /** The only one who can read the note, null for everyone. */
  reader: string | null;
};

// The first fields of what Seal makes, enough to read the key id.
const Head = bcs.struct('Head', { version: bcs.u8(), packageId: bcs.Address, id: bcs.byteVector() });

/** The key id that icewell::note checks. */
const keyOf = ({ opensAt, reader }: Lock) =>
  new Uint8Array([
    ...bcs.bool().serialize(reader !== null).toBytes(),
    ...bcs.u64().serialize(opensAt).toBytes(),
    ...(reader === null ? [] : bcs.Address.serialize(reader).toBytes()),
  ]);

let shared: Promise<SealClient> | null = null;

function servers(client: SuiGrpcClient) {
  shared ??= import('@mysten/seal').then(
    ({ SealClient }) =>
      new SealClient({
        suiClient: client,
        serverConfigs: SERVERS.map((objectId) => ({ objectId, weight: 1 })),
        verifyKeyServers: false,
      }),
  );
  shared.catch(() => (shared = null));
  return shared;
}

export async function sealNote(client: SuiGrpcClient, d: Deployment, text: string, lock: Lock) {
  const { encryptedObject } = await (await servers(client)).encrypt({
    threshold: NEEDED,
    packageId: d.icewell,
    id: toHex(keyOf(lock)),
    data: new TextEncoder().encode(text),
  });
  return encryptedObject;
}

/** When a note opens and for whom, null when it was not sealed for this contract. */
export function lockOf(d: Deployment, note: Uint8Array): Lock | null {
  try {
    const { packageId, id } = Head.parse(note);
    if (packageId !== normalizeSuiAddress(d.icewell)) return null;
    const key = Uint8Array.from(id);
    const opensAt = Number(bcs.u64().parse(key.slice(1, 9)));
    if (key[0] === 0 && key.length === 9) return { opensAt, reader: null };
    if (key[0] === 1 && key.length === 41) return { opensAt, reader: bcs.Address.parse(key.slice(9)) };
    return null;
  } catch {
    return null;
  }
}

/** Asks the key servers for the text. `sign` is only needed when the note is for one reader. */
export async function openNote(
  client: SuiGrpcClient,
  d: Deployment,
  note: Uint8Array,
  sign: (message: Uint8Array) => Promise<string>,
) {
  const lock = lockOf(d, note);
  if (!lock) throw new Error('This note was not sealed by Icewell.');
  const { SessionKey } = await import('@mysten/seal');
  // everyone may read an open note, so a key that lives for this one question will do
  const anyone = lock.reader === null ? new Ed25519Keypair() : undefined;
  const session = await SessionKey.create({
    address: lock.reader ?? anyone!.toSuiAddress(),
    packageId: d.icewell,
    ttlMin: 10,
    signer: anyone,
    suiClient: client,
  });
  if (!anyone) await session.setPersonalMessageSignature(await sign(session.getPersonalMessage()));

  const tx = new Transaction();
  tx.moveCall({
    target: `${d.icewell}::note::seal_approve`,
    arguments: [tx.pure.vector('u8', keyOf(lock)), tx.object.clock()],
  });
  const text = await (await servers(client)).decrypt({
    data: note,
    sessionKey: session,
    txBytes: await tx.build({ client, onlyTransactionKind: true }),
  });
  return new TextDecoder().decode(text);
}
