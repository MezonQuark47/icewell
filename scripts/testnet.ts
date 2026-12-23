// Puts Icewell on Sui testnet, one step at a time:
//   npm run testnet -- address     shows the publisher and the well, their keys are made on the first run
//   npm run testnet -- faucet      asks the public faucet for test SUI
//   npm run testnet -- open        publishes both packages and opens the well
//   npm run testnet -- badge       gives the Ice Age its name and picture
//   npm run testnet -- freeze 5    freezes the next five of the first blocks
//   npm run testnet -- thaw        thaws every block whose day has come
//   npm run testnet -- note        seals a note and checks that it stays shut until its moment
//   npm run testnet -- lock        gives up the right to ever change the contracts
// With SUI_NETWORK=localnet the same steps run on a local network.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { bcs } from '@mysten/sui/bcs';
import { getFaucetHost, requestSuiFromFaucetV2 } from '@mysten/sui/faucet';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Transaction } from '@mysten/sui/transactions';
import { UNIT, type Coin, type Deployment } from '../src/chain/deployment.ts';
import { readIce, readWell } from '../src/chain/ice.ts';
import { crack, freeze, sipLofi, thaw } from '../src/chain/moves.ts';
import { openNote, sealNote } from '../src/chain/note.ts';
import { askFaucet } from './faucet.ts';
import { build, publish, send } from './publish.ts';

const network = process.env.SUI_NETWORK === 'localnet' ? 'localnet' : 'testnet';
const rpc = network === 'testnet' ? 'https://fullnode.testnet.sui.io:443' : 'http://127.0.0.1:9000';
const saved = network === 'testnet' ? 'src/chain/testnet.json' : 'dist/localnet.json';
const keys = `.env.${network}`;
const SITE = 'https://mezonquark47.github.io/icewell/';
const client = new SuiGrpcClient({ network, baseUrl: rpc });

/** Keys stay in a file that git ignores. They hold test coins only. */
function key(name: string) {
  const found = existsSync(keys) ? parseEnv(readFileSync(keys, 'utf8'))[name] : undefined;
  if (found) return Ed25519Keypair.fromSecretKey(found);
  const fresh = new Ed25519Keypair();
  appendFileSync(keys, `${name}=${fresh.getSecretKey()}\n`);
  return fresh;
}

const publisher = key('PUBLISHER');
const me = publisher.toSuiAddress();
const well = key('WELL').toSuiAddress();
const deployment = () => JSON.parse(readFileSync(saved, 'utf8')) as Deployment & { publisher: string };

async function validator() {
  const { response } = await client.ledgerService.getEpoch({ readMask: { paths: ['system_state.validators'] } });
  const all = response.epoch!.systemState!.validators!.activeValidators;
  return [...all].sort((a, b) => Number(a.commissionRate ?? 0n) - Number(b.commissionRate ?? 0n))[0]!.address!;
}

const DAY = 86_400_000;
const NEW_YEAR = Date.UTC(2028, 0, 1);

/** Our own blocks, so that the valley is not empty. `days` counts from the freeze, 0 means until 2028. */
const first: {
  promise: string;
  coin: Coin;
  units: number;
  bps: number;
  days: number;
  broken?: true;
  yeti?: number;
  note?: string;
}[] = [
  { promise: 'No leverage in 2027', coin: 'SUI', units: 1, bps: 1_000, days: 0, note: 'Dear me in 2028, was it hard?' },
  { promise: 'Film the Icewell video before Sunday', coin: 'SUI', units: 1, bps: 2_500, days: 4, note: 'If you can read this, the video is done.' },
  { promise: 'I won’t sell my LOFI before 2028', coin: 'LOFI', units: 400, bps: 1_000, days: 0 },
  { promise: 'Read the whole Move book', coin: 'SUI', units: 1, bps: 1_000, days: 60 },
  { promise: 'No chart after midnight this week', coin: 'SUI', units: 0.05, bps: 1_000, days: 3, broken: true },
  { promise: 'Run ten kilometres without a break', coin: 'SUI', units: 1, bps: 500, days: 120 },
  { promise: 'Call home every Sunday', coin: 'SUI', units: 0.1, bps: 500, days: 0 },
  { promise: 'Ship a game before the summer', coin: 'SUI', units: 1, bps: 2_500, days: 180, yeti: 42 },
  { promise: 'No sugar until the hackathon is over', coin: 'SUI', units: 0.05, bps: 1_000, days: 2 },
  { promise: 'Hold this bag until the ice melts', coin: 'LOFI', units: 250, bps: 2_500, days: 90 },
  { promise: 'Learn to swim properly', coin: 'SUI', units: 0.1, bps: 1_000, days: 200 },
  { promise: 'Twelve books in 2027', coin: 'SUI', units: 1, bps: 1_000, days: 0 },
  { promise: 'Early to bed for two nights', coin: 'SUI', units: 0.05, bps: 500, days: 2, note: 'Slept nine hours. The bugs were still there.' },
  { promise: 'No impulse mints this month', coin: 'LOFI', units: 100, bps: 1_000, days: 30, broken: true },
  { promise: 'Write tests before the code', coin: 'SUI', units: 0.1, bps: 2_500, days: 45 },
  { promise: 'Plant a tree in spring', coin: 'SUI', units: 0.1, bps: 1_000, days: 100 },
  { promise: 'One week without buying a dip', coin: 'SUI', units: 1, bps: 1_000, days: 6 },
  { promise: 'Answer every message within a day', coin: 'SUI', units: 0.05, bps: 500, days: 21 },
];

const steps: Record<string, (argument: string | undefined) => Promise<void>> = {
  async address() {
    const { balance } = await client.core.getBalance({ owner: me });
    console.log(`publisher ${me} with ${Number(balance.balance) / 1e9} SUI\nwell      ${well}`);
  },

  async faucet() {
    if (network === 'testnet') await askFaucet(me);
    else await requestSuiFromFaucetV2({ host: getFaucetHost(network), recipient: me });
    await steps.address!(undefined);
  },

  async open() {
    if (existsSync(saved)) throw new Error(`${saved} is there already, the well is open.`);
    // publishing costs a flat 1 SUI for each package, and half a deployment is of no use
    const { balance } = await client.core.getBalance({ owner: me });
    if (BigInt(balance.balance) < (23n * UNIT) / 10n) throw new Error('This takes about 2.3 SUI, ask the faucet again.');
    const icewell = await publish(client, publisher, build('move/icewell'));
    const lofi = await publish(client, publisher, build('move/test_lofi'));
    const tx = new Transaction();
    tx.moveCall({
      target: `${icewell.id}::well::open`,
      arguments: [tx.object(icewell.find('::well::WellKey')), tx.pure.address(well)],
    });
    // wallets read the name of a coin from the registry, which has to take the currency in first
    tx.moveCall({
      target: '0x2::coin_registry::finalize_registration',
      typeArguments: [`${lofi.id}::lofi::LOFI`],
      arguments: [tx.object('0xc'), tx.object(lofi.find(`::coin_registry::Currency<${lofi.id}::lofi::LOFI>`))],
    });
    const done = await send(client, publisher, tx);
    const d: Deployment & { publisher: string } = {
      network,
      rpc,
      icewell: icewell.id,
      well: done.effects.changedObjects.find((o) => done.objectTypes[o.objectId]?.endsWith('::well::Well'))!.objectId,
      lofi: lofi.id,
      tap: lofi.find('::lofi::Tap'),
      publisher: me,
    };
    writeFileSync(saved, `${JSON.stringify(d, null, 2)}\n`);
    await send(client, publisher, sipLofi(d, me));
    console.log(d);
  },

  async badge() {
    const d = deployment();
    const type = `${d.icewell}::ice_age::IceAge`;
    const { objects } = await client.core.listOwnedObjects({ owner: me, type: '0x2::package::Publisher', include: { content: true } });
    const layout = bcs.struct('Publisher', { id: bcs.Address, package: bcs.string(), module_name: bcs.string() });
    const proof = objects.find((o) => d.icewell.endsWith(layout.parse(o.content).package))!;
    const tx = new Transaction();
    const [display, cap] = tx.moveCall({
      target: '0x2::display_registry::new_with_publisher',
      typeArguments: [type],
      arguments: [tx.object('0xd'), tx.object(proof.objectId)],
    });
    const fields = {
      name: 'Ice Age {number}',
      description: 'A promise kept: {promise}',
      image_url: `${SITE}ice-age.jpg`,
      link: `${SITE}#/ice/{number}`,
      project_url: SITE,
    };
    for (const [name, value] of Object.entries(fields)) {
      tx.moveCall({
        target: '0x2::display_registry::set',
        typeArguments: [type],
        arguments: [display!, cap!, tx.pure.string(name), tx.pure.string(value)],
      });
    }
    tx.moveCall({ target: '0x2::display_registry::share', typeArguments: [type], arguments: [display!] });
    tx.transferObjects([cap!], me);
    await send(client, publisher, tx);
    console.log('The Ice Age has a face.');
  },

  async freeze(argument) {
    const d = deployment();
    const { blocks } = await readWell(client, d);
    const mine = (await readIce(client, d, Array.from({ length: blocks }, (_, i) => i + 1))).filter((x) => x.maker === me);
    const done = new Set(mine.map((x) => x.promise));
    const pool = await validator();
    for (const block of first.filter((x) => !done.has(x.promise)).slice(0, Number(argument ?? 1))) {
      const thawsAt = block.days ? Date.now() + block.days * DAY : NEW_YEAR;
      const sealed = block.note && network === 'testnet';
      const terms = {
        coin: block.coin,
        amount: BigInt(Math.round(block.units * 1000)) * (UNIT / 1000n),
        receiver: me,
        shareBps: block.bps,
        thaws: { at: thawsAt },
        promise: block.promise,
        note: sealed ? await sealNote(client, d, block.note!, { opensAt: thawsAt, reader: null }) : new Uint8Array(),
        yeti: block.yeti ?? 0,
      };
      await send(client, publisher, freeze(d, terms, pool));
      console.log(`frozen: ${block.units} ${block.coin}, ${block.promise}`);
      if (!block.broken) continue;
      const now = await readWell(client, d);
      const ice = (await readIce(client, d, [now.blocks])).find((x) => x.promise === block.promise)!;
      await send(client, publisher, crack(d, ice));
      console.log(`broken: ${block.promise}`);
    }
    await steps.address!(undefined);
  },

  async thaw() {
    const d = deployment();
    const { blocks } = await readWell(client, d);
    const all = await readIce(client, d, Array.from({ length: blocks }, (_, i) => i + 1));
    for (const ice of all.filter((x) => x.state === 'frozen' && x.thawsAt <= Date.now())) {
      await send(client, publisher, thaw(d, ice));
      console.log(`thawed: block ${ice.number}, ${ice.promise}`);
    }
    console.log(await readWell(client, d));
  },

  async note() {
    const d = deployment();
    const opensAt = Date.now() + 20_000;
    const note = await sealNote(client, d, 'The ice is gone.', { opensAt, reader: me });
    const read = () => openNote(client, d, note, async (message) => (await publisher.signPersonalMessage(message)).signature);
    console.log('before its moment:', await read().catch((error: Error) => error.message));
    await new Promise((done) => setTimeout(done, opensAt + 3_000 - Date.now()));
    console.log('after it:', await read());
  },

  async lock() {
    const { objects } = await client.core.listOwnedObjects({ owner: me, type: '0x2::package::UpgradeCap' });
    const tx = new Transaction();
    for (const cap of objects) {
      tx.moveCall({ target: '0x2::package::make_immutable', arguments: [tx.object(cap.objectId)] });
    }
    await send(client, publisher, tx);
    console.log(`${objects.length} packages can never change again.`);
  },
};

const [name = '', argument] = process.argv.slice(2);
if (!steps[name]) throw new Error(`Steps: ${Object.keys(steps).join(', ')}`);
await steps[name](argument);
