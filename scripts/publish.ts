import { spawnSync } from 'node:child_process';
import type { Signer } from '@mysten/sui/cryptography';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';

type Built = { modules: string[]; dependencies: string[] };

/** Compiles with the testnet pins, which also fit a local network of the same release. */
export function build(folder: string): Built {
  const sui = process.env.SUI_BIN ?? 'sui';
  const run = spawnSync(
    sui,
    ['move', 'build', '--build-env', 'testnet', '--dump-bytecode-as-base64', '-p', folder],
    { encoding: 'utf8' },
  );
  if (run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
  return JSON.parse(run.stdout.slice(run.stdout.indexOf('{')));
}

export async function send(client: SuiGrpcClient, signer: Signer, transaction: Transaction) {
  const result = await client.signAndExecuteTransaction({
    transaction,
    signer,
    include: { effects: true, objectTypes: true, balanceChanges: true, events: true },
  });
  if (result.$kind === 'FailedTransaction') {
    throw new Error(result.FailedTransaction.status.error?.message ?? 'The transaction failed.');
  }
  await client.waitForTransaction({ digest: result.Transaction.digest });
  return result.Transaction;
}

/** Publishes a package and returns its id with every object it created, by type. */
export async function publish(client: SuiGrpcClient, signer: Signer, built: Built) {
  const tx = new Transaction();
  const cap = tx.publish(built);
  tx.transferObjects([cap], signer.toSuiAddress());
  const done = await send(client, signer, tx);

  const created = done.effects.changedObjects.filter((change) => change.idOperation === 'Created');
  const id = created.find((change) => change.outputState === 'PackageWrite')!.objectId;
  const find = (type: string) => {
    const match = created.find((change) => done.objectTypes[change.objectId]?.endsWith(type));
    if (!match) throw new Error(`Publishing did not create ${type}`);
    return match.objectId;
  };
  return { id, find };
}
