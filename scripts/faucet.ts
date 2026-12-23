// The public testnet faucet has no rate limit. It asks every script for a proof of work instead:
// https://faucet.sui.io/pow-spec/
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { argon2d } from '@noble/hashes/argon2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

type Challenge = Record<
  | 'domain' | 'algorithm' | 'salt' | 'chainId' | 'checkpointSeq' | 'checkpointDigest'
  | 'randomBytes' | 'faucetAddress' | 'recipient' | 'threshold' | 'amountMist',
  string
> &
  Record<'version' | 'argon2Version' | 'memorySize' | 'iterations' | 'parallelism' | 'hashLength' | 'windowSeconds', number>;

type Proof = { nonce: string; hashHex: string };
type Work = { head: string; salt: string; threshold: string; first: number; step: number };

const FAUCET = 'https://faucet.testnet.sui.io';

function prove({ head, salt, threshold, first, step }: Work): Proof {
  const limit = BigInt(threshold);
  for (let nonce = BigInt(first); ; nonce += BigInt(step)) {
    const out = argon2d(`${head}\n${nonce}`, salt, { m: 8192, t: 1, p: 1, dkLen: 32, version: 0x13 });
    if (new DataView(out.buffer, out.byteOffset).getBigUint64(0) < limit) {
      return { nonce: String(nonce), hashHex: bytesToHex(out) };
    }
  }
}

if (!isMainThread) parentPort!.postMessage(prove(workerData as Work));

/** Null when the challenge got too old before a proof was found. */
function solve(challenge: Challenge) {
  const { domain, chainId, checkpointSeq, checkpointDigest, randomBytes, faucetAddress, recipient, salt, threshold } = challenge;
  const head = [domain, chainId, checkpointSeq, checkpointDigest, randomBytes, faucetAddress, recipient].join('\n');
  // the rest of the machine stays free
  const step = Math.max(1, availableParallelism() - 4);
  const workers = Array.from(
    { length: step },
    (_, first) => new Worker(new URL(import.meta.url), { workerData: { head, salt, threshold, first, step } satisfies Work }),
  );
  let timer: NodeJS.Timeout;
  return new Promise<Proof | null>((done, fail) => {
    timer = setTimeout(() => done(null), (challenge.windowSeconds - 10) * 1000);
    for (const worker of workers) worker.on('message', done).on('error', fail);
  }).finally(() => {
    clearTimeout(timer);
    return Promise.all(workers.map((worker) => worker.terminate()));
  });
}

/** One payout. Throws whenever it is not certain that asking again is fair. */
export async function askFaucet(recipient: string) {
  for (let round = 0; round < 3; round += 1) {
    const challenge = (await (await fetch(`${FAUCET}/v3/challenge?recipient=${recipient}`)).json()) as Challenge;
    const { version, algorithm, argon2Version, memorySize, iterations, parallelism, hashLength } = challenge;
    const rules = [version, algorithm, argon2Version, memorySize, iterations, parallelism, hashLength].join();
    if (rules !== '1,argon2d,19,8192,1,1,32') throw new Error(`The faucet has new rules: ${rules}`);

    const proof = await solve(challenge);
    if (!proof) continue;
    const response = await fetch(`${FAUCET}/v3/gas`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recipient, checkpointSeq: challenge.checkpointSeq, ...proof }),
    });
    const result = (await response.json()) as { status?: string; code?: string; digest?: string; amountMist?: string };
    if (result.status === 'success') return result;
    if (result.code !== 'stale_checkpoint') throw new Error(`The faucet did not pay: ${JSON.stringify(result)}`);
  }
  throw new Error('The faucet wants more work than this machine can do in time.');
}
