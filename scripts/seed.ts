// Fills a fresh local network with a well and some blocks, and points `npm run dev` at it:
//   sui start --with-faucet --force-regenesis
//   npm run seed
import { writeFileSync } from 'node:fs';
import { requestSuiFromFaucetV2 } from '@mysten/sui/faucet';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Transaction } from '@mysten/sui/transactions';
import { UNIT, type Deployment } from '../src/chain/deployment.ts';
import { readIce, readWell } from '../src/chain/ice.ts';
import { crack, freeze, sipLofi, thaw, type Terms } from '../src/chain/moves.ts';
import { build, publish, send } from './publish.ts';

const rpc = 'http://127.0.0.1:9000';
const client = new SuiGrpcClient({ network: 'localnet', baseUrl: rpc });
const makers = [new Ed25519Keypair(), new Ed25519Keypair(), new Ed25519Keypair()];
await Promise.all(
  makers.map((key) => requestSuiFromFaucetV2({ host: 'http://127.0.0.1:9123', recipient: key.toSuiAddress() })),
);
const [first, second] = makers as [Ed25519Keypair, Ed25519Keypair, Ed25519Keypair];

const [icewell, lofi] = await Promise.all([
  publish(client, first, build('move/icewell')),
  publish(client, second, build('move/test_lofi')),
]);
const opening = new Transaction();
opening.moveCall({
  target: `${icewell.id}::well::open`,
  arguments: [opening.object(icewell.find('::well::WellKey')), opening.pure.address(new Ed25519Keypair().toSuiAddress())],
});
const opened = await send(client, first, opening);
const d: Deployment = {
  network: 'localnet',
  rpc,
  icewell: icewell.id,
  well: opened.effects.changedObjects.find((o) => opened.objectTypes[o.objectId]?.endsWith('::well::Well'))!.objectId,
  lofi: lofi.id,
  tap: lofi.find('::lofi::Tap'),
};
const { response } = await client.ledgerService.getEpoch({ readMask: { paths: ['system_state.validators'] } });
const validator = response.epoch!.systemState!.validators!.activeValidators[0]!.address!;
await Promise.all(makers.map((key) => send(client, key, sipLofi(d, key.toSuiAddress()))));

const day = 86_400_000;
const promises = [
  'I will not sell my LOFI before 2028', 'No cigarettes until spring', 'I will run a marathon in 2027',
  'Ship my game before summer', 'Call my grandmother every Sunday', 'No leverage for a whole year',
  'Learn to swim', 'Finish the novel', 'I will not open the chart at dinner', 'Save for the trip to Tromso',
  'Walk to work all winter', 'Read twelve books in 2027', 'No impulse mints', 'Plant forty trees',
  'Hold until the next halving', 'Quit sugar for a month', 'Learn Move properly', 'Be home before eight',
];
const amounts = [0.1, 0.5, 1, 2, 3, 5, 10, 25, 60, 120];
const count = 34;
const short = (i: number) => i % 5 === 1;
for (let i = 0; i < count; i += 1) {
  const key = makers[i % 3]!;
  const fish = i % 7 === 3;
  const terms: Terms = {
    coin: fish ? 'LOFI' : 'SUI',
    amount: BigInt(Math.round(amounts[(i * 7) % 10]! * 1000)) * (UNIT / 1000n),
    receiver: key.toSuiAddress(),
    shareBps: [500, 1_000, 2_500][i % 3]!,
    thawsAt: short(i) ? Date.now() + 13_000 : Date.now() + (3 + ((i * 37) % 400)) * day,
    promise: promises[i % promises.length]!,
    note: new Uint8Array(),
    yeti: 0,
  };
  await send(client, key, freeze(d, terms, validator));
}
const all = await readIce(client, d, Array.from({ length: count }, (_, i) => i + 1));
const owner = (address: string) => makers.find((key) => key.toSuiAddress() === address)!;
for (const ice of all.filter((x) => x.number % 6 === 5 && !short(x.number - 1))) {
  await send(client, owner(ice.maker), crack(d, ice));
}
const due = all.filter((x) => short(x.number - 1));
await new Promise((done) => setTimeout(done, Math.max(0, due.at(-1)!.thawsAt + 1_500 - Date.now())));
// the first one stays due, so that the page has something to thaw
for (const ice of due.slice(1)) await send(client, first, thaw(d, ice));

writeFileSync('.env.development.local', `VITE_DEPLOYMENT='${JSON.stringify(d)}'\n`);
const { water, ...numbers } = await readWell(client, d);
console.log(numbers, `${Number(water.SUI) / 1e9} SUI and ${Number(water.LOFI) / 1e9} LOFI in the well`);
