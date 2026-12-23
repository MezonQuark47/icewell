// Runs the whole loop against a local network, with real staking:
//   sui start --with-faucet --force-regenesis --epoch-duration-ms 12000
//   npm run e2e
import { bcs } from '@mysten/sui/bcs';
import { requestSuiFromFaucetV2 } from '@mysten/sui/faucet';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Transaction } from '@mysten/sui/transactions';
import { coinType, UNIT, type Deployment } from '../src/chain/deployment.ts';
import { iceAddress, readIce, readWell } from '../src/chain/ice.ts';
import { crack, freeze, sipLofi, thaw, type Terms } from '../src/chain/moves.ts';
import { build, publish, send } from './publish.ts';

const rpc = 'http://127.0.0.1:9000';
const client = new SuiGrpcClient({ network: 'localnet', baseUrl: rpc });
const maker = new Ed25519Keypair();
const friend = new Ed25519Keypair();
const stranger = new Ed25519Keypair();
const well = new Ed25519Keypair().toSuiAddress();

let failures = 0;
function check(what: string, got: unknown, want: unknown) {
  const ok = String(got) === String(want);
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: got ${got}, want ${want}`}`);
}

async function refuses(what: string, reason: string, signer: Ed25519Keypair, tx: Transaction) {
  const outcome = await send(client, signer, tx).then(() => 'went through', (error: Error) => error.message);
  check(what, (outcome !== 'went through' && outcome.includes(reason)) || outcome, true);
}

const balance = async (owner: string, type = '0x2::sui::SUI') =>
  BigInt((await client.core.getBalance({ owner, coinType: type })).balance.balance);

const until = (time: number) => new Promise((done) => setTimeout(done, Math.max(0, time - Date.now())));

for (const key of [maker, stranger]) {
  await requestSuiFromFaucetV2({ host: 'http://127.0.0.1:9123', recipient: key.toSuiAddress() });
}

const icewell = await publish(client, maker, build('move/icewell'));
const lofi = await publish(client, stranger, build('move/test_lofi'));

const opening = new Transaction();
opening.moveCall({
  target: `${icewell.id}::well::open`,
  arguments: [opening.object(icewell.find('::well::WellKey')), opening.pure.address(well)],
});
const opened = await send(client, maker, opening);
const d: Deployment = {
  network: 'localnet',
  rpc,
  icewell: icewell.id,
  well: opened.effects.changedObjects.find((o) => opened.objectTypes[o.objectId]?.endsWith('::well::Well'))!
    .objectId,
  lofi: lofi.id,
  tap: lofi.find('::lofi::Tap'),
};

const { response } = await client.ledgerService.getEpoch({ readMask: { paths: ['epoch', 'system_state.validators'] } });
const validator = response.epoch!.systemState!.validators!.activeValidators[0]!.address!;

const start = Date.now();
const terms = (change: Partial<Terms>): Terms => ({
  coin: 'SUI',
  amount: 300n * UNIT,
  receiver: maker.toSuiAddress(),
  shareBps: 1_000,
  thaws: { at: start + 47_000 },
  promise: 'I will not sell in 2027',
  note: new Uint8Array(),
  yeti: 0,
  ...change,
});
const frost = async (change: Partial<Terms>) => {
  await send(client, maker, freeze(d, terms(change), validator));
  const { blocks } = await readWell(client, d);
  return blocks;
};
const look = async (number: number) => (await readIce(client, d, [number]))[0]!;

await send(client, maker, sipLofi(d, maker.toSuiAddress()));

const gift = await frost({
  amount: UNIT / 10n,
  receiver: friend.toSuiAddress(),
  thaws: { at: Date.now() + 15_000 },
  note: new Uint8Array([1, 2, 3]),
  yeti: 758,
});
const kept = await frost({});
const broken = await frost({ shareBps: 2_500 });
const regret = await frost({ amount: 100n * UNIT });
const fish = await frost({ coin: 'LOFI', amount: 500n * UNIT });

const present = await look(gift);
check('blocks are numbered in order', [gift, kept, broken, regret, fish], [1, 2, 3, 4, 5]);
check('the address of a block follows from its number', present.id, iceAddress(d, gift));
check('a small gift is not staked', present.stake, null);
check('the note and the yeti are stored', `${present.note} ${present.yeti}`, '1,2,3 758');
check('a larger amount is staked', (await look(kept)).stake !== null, true);

await refuses('nobody can thaw early', 'day has not come', stranger, thaw(d, await look(kept)));
await refuses('a stranger cannot crack', 'Only the maker', stranger, crack(d, await look(kept)));

const wallet = maker.toSuiAddress();
const lofiType = coinType(d, 'LOFI');
await send(client, maker, crack(d, await look(fish)));
check('cracked LOFI: the maker keeps 90%', await balance(wallet, lofiType), 950n * UNIT);
check('cracked LOFI: the well gets 10%', await balance(well, lofiType), 50n * UNIT);

await send(client, maker, crack(d, await look(regret)));
const early = await look(regret);
check('cracked before the stake is active: the well gets the share only', early.water, 10n * UNIT);
check('and it was paid out at once', await balance(well), 10n * UNIT);
await refuses('cracked ice cannot be cracked again', 'already been', maker, crack(d, early));

await until(present.thawsAt + 1_500);
await send(client, stranger, thaw(d, await look(gift)));
check('a stranger thaws the gift and the friend is paid in full', await balance(friend.toSuiAddress()), UNIT / 10n);
check('the gift is over', (await look(gift)).state, 'kept');

await until(start + 42_000);
await send(client, maker, crack(d, await look(broken)));
const cracked = await look(broken);
const share = 75n * UNIT;
check('cracked after two epochs: share and meltwater', cracked.water > share, true);

await until(start + 48_500);
const before = await balance(wallet);
await send(client, stranger, thaw(d, await look(kept)));
const melted = await look(kept);
check('the kept promise pays back exactly what went in', (await balance(wallet)) - before, 300n * UNIT);
check('and its meltwater went to the well', melted.water > 0n, true);

const end = await readWell(client, d);
const poured = 10n * UNIT + cracked.water + melted.water;
check('the well counts every drop of SUI', end.water.SUI, poured);
check('the address of the well holds every drop', await balance(well), poured);
check('the well counts LOFI apart', end.water.LOFI, 50n * UNIT);
check('kept and cracked', [end.kept, end.cracked], [2, 3]);

const { objects: ages } = await client.core.listOwnedObjects({
  owner: wallet,
  type: `${d.icewell}::ice_age::IceAge`,
});
check('the maker has two ice ages', ages.length, 2);
const escape = new Transaction();
escape.transferObjects([ages[0]!.objectId], friend.toSuiAddress());
await refuses('an ice age cannot be transferred', '', maker, escape);

const slow = freeze(d, terms({ amount: UNIT / 10n, thaws: { after: 60_000 } }), validator);
await until(Date.now() + 5_000);
const { events } = await send(client, maker, slow);
const frozen = events.find((event) => event.eventType.endsWith('::ice::IceFrozen'))!;
check('the event of a new block starts with its number', bcs.u64().parse(frozen.bcs.slice(0, 8)), 6);
const minute = await look(6);
check('a minute starts when the coins go in', minute.thawsAt - minute.frozenAt, 60_000);

const interest = Number(melted.water) / Number(300n * UNIT);
console.log(`meltwater of 300 SUI after three short epochs: ${melted.water} MIST (${(interest * 100).toFixed(4)}%)`);
console.log(failures ? `${failures} checks failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
