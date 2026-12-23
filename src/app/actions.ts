import { bcs } from '@mysten/sui/bcs';
import type { Transaction } from '@mysten/sui/transactions';
import type { Ice } from '../chain/ice.ts';
import { crack, freeze, sipLofi, thaw, type Terms } from '../chain/moves.ts';
import { openNote, sealNote, type Lock } from '../chain/note.ts';
import { client, dAppKit, deployment } from './net.ts';

/** Signs with the connected wallet and waits until the result can be read. */
async function run(transaction: Transaction) {
  const result = await dAppKit.signAndExecuteTransaction({ transaction });
  if (result.$kind === 'FailedTransaction') {
    throw new Error(result.FailedTransaction.status.error?.message ?? 'The transaction failed.');
  }
  const { digest } = result.Transaction;
  const done = await client.waitForTransaction({ digest, include: { events: true } });
  return { digest, events: done.Transaction?.events ?? [] };
}

let cheapest: Promise<string> | null = null;

/** The active validator that keeps the smallest part of the rewards. */
function validator() {
  cheapest ??= client.ledgerService
    .getEpoch({ readMask: { paths: ['system_state.validators'] } })
    .then(({ response }) => {
      const all = response.epoch?.systemState?.validators?.activeValidators ?? [];
      const [best] = [...all].sort((a, b) => Number(a.commissionRate ?? 0n) - Number(b.commissionRate ?? 0n));
      if (!best?.address) throw new Error('No validator could be found.');
      return best.address;
    });
  cheapest.catch(() => (cheapest = null));
  return cheapest;
}

/** Returns the number of the new block. */
export async function freezeCoins(terms: Terms) {
  const { events, digest } = await run(freeze(deployment, terms, await validator()));
  const frozen = events.find((event) => event.eventType.endsWith('::ice::IceFrozen'));
  if (!frozen) throw new Error(`The block was made in ${digest}, but its number could not be read.`);
  return Number(bcs.u64().parse(frozen.bcs.slice(0, 8)));
}

export const thawIce = (ice: Ice) => run(thaw(deployment, ice));
export const crackIce = (ice: Ice) => run(crack(deployment, ice));
export const getLofi = (to: string) => run(sipLofi(deployment, to));

/** The key servers only know packages on testnet. */
export const canSeal = deployment.network === 'testnet';
export const seal = (text: string, lock: Lock) => sealNote(client, deployment, text, lock);
export const unseal = (note: Uint8Array) =>
  openNote(client, deployment, note, async (message) => (await dAppKit.signPersonalMessage({ message })).signature);
