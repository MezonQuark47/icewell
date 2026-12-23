# Icewell

**Keep your word or fill a well.**

Freeze SUI or LOFI behind a promise until the day you pick. Keep it, and every coin comes back. Break it, and the share you agreed to goes to a water well. Frozen SUI is staked the whole time, and what it earns, the meltwater, goes to the well as well.

![A glacier valley at dusk: yetis asleep in blocks of ice, a stream and a stone well](public/still.webp)

**[Open Icewell](https://mezonquark47.github.io/icewell/)** or [watch the film](https://youtu.be/KgM1CsOizQc) (3 minutes)

Made for CLAY Hackathon III. It runs on Sui testnet with test coins and is not affiliated with the Lofi Foundation.

## Try it in a minute

1. Open [the page](https://mezonquark47.github.io/icewell/) with a Sui wallet that is set to testnet. The wallet window links to the faucet.
2. Freeze 0.1 SUI for one minute behind any promise.
3. Wait for the minute to pass and wake the yeti. All of it comes back, together with an Ice Age, a badge that can't be sold or sent.

Or crack the ice before the minute is over and watch your share run down to the well.

## What happens to the coins

| | Kept | Broken |
|---|---|---|
| When | from the chosen day on | any time before it |
| Who can do it | anyone, the coins only go to the receiver | only the one who promised |
| Receiver gets | everything that was frozen | nothing, the rest goes back to the maker |
| Well gets | the staking rewards | the agreed share and the staking rewards |
| Badge | an Ice Age | none |

The share is set at the start, from 1% to 50%. The day can be 10 seconds to 10 years away. A length like a week starts when the coins go in: the same transaction adds it to the clock of the chain, so nobody loses time in the wallet window. A block can be a present: the receiver is then somebody else, and the maker can still break it until the day.

## The contract

Four small modules in [`move/icewell`](move/icewell/sources):

- **`ice`** holds the coins. From 1 SUI up it stakes them with a validator and keeps the `StakedSui` inside the block. Smaller amounts and other coins are held as they are, because the network takes no stake below 1 SUI.
- **`well`** counts blocks, kept and broken promises, and the water in every coin. Water never rests in it. It is paid out to one address in the transaction in which it arrives. The key that opens the well is destroyed when it opens, so that address is final.
- **`ice_age`** is the badge. It has no `store` and no function that moves it.
- **`note`** decides who may open a sealed note, and when.

There is no admin function and no fee. The right to upgrade the contracts was [burned on December 23](https://suiscan.xyz/testnet/tx/Cp3MySdbLfemJoTqmd58mSciFpbqhAaWCJ5JHMzKMWZe), so nobody can change them anymore, not even us. All we can still edit is how wallets show the badge and the test coin.

Every block is a shared object whose address is derived from the well and the block number, so the page finds block 12 without an indexer.

On Sui testnet:

| | |
|---|---|
| Contract | [`0x35e2f9e4d1d32e32b5545a9aea0382299ce2e28d761ddd163cb36055dd0f5fc1`](https://suiscan.xyz/testnet/object/0x35e2f9e4d1d32e32b5545a9aea0382299ce2e28d761ddd163cb36055dd0f5fc1) |
| Well | [`0x8428fb92adfc377b49bc3be4b764f707ce142d3e9ee197d133e042e1e43b297a`](https://suiscan.xyz/testnet/object/0x8428fb92adfc377b49bc3be4b764f707ce142d3e9ee197d133e042e1e43b297a) |
| Its water goes to | [`0x1555a9b81b1cecdbe8f7b19fceac4f811015d9cbf463d90e96fe939d5896074f`](https://suiscan.xyz/testnet/account/0x1555a9b81b1cecdbe8f7b19fceac4f811015d9cbf463d90e96fe939d5896074f) |
| Test LOFI | [`0xe44db7b2d837b07fd00d5f9cd7548785971e7c66388fd1e7d0a35be042f8af42`](https://suiscan.xyz/testnet/object/0xe44db7b2d837b07fd00d5f9cd7548785971e7c66388fd1e7d0a35be042f8af42) |

### Sealed notes

A block can carry a note that opens on the day, for the receiver only or for everyone. It is encrypted in the browser with [Seal](https://seal-docs.wal.app) and stored in the block. Four key servers of four operators hold the lock, and two of them have to agree that the moment has come. The moment is part of the seal and is set before the wallet opens, so with a length like a week the servers can hand out the key some seconds before the ice thaws. The page waits for the ice. Two of four is also the limit of the promise: two operators who break the rules together could read a note early.

## The page

A static site: React, three.js, public Sui endpoints. No server, no database, no API key.

- Every block in the valley is a block on chain, and the water in the well is what it has really received, on a scale where every step up means ten times more.
- The yetis, the glacier and the well were modelled for this project in Blender by the scripts in [`art`](art). Light and snow are baked, the ice and the water are shaders in [`src/scene`](src/scene).
- You can freeze the picture of a Mystic Yeti into your block. It is read from Sui mainnet and Walrus when needed and is not stored here. The page does not check who owns it.

## Run it yourself

You need Node 22.18 or newer and the [Sui CLI](https://docs.sui.io/guides/developer/getting-started/sui-install).

```sh
npm install
sui start --with-faucet --force-regenesis   # in a second terminal
npm run seed                                # a well and 34 blocks on the local network
npm run dev
```

The local page has a throwaway wallet built in and fills it with test SUI, so no extension is needed. Notes can't be sealed there, because the key servers only know testnet. Without the local network, `npm install` and `npm run dev` are enough: the page then shows the blocks on testnet.

Tests:

```sh
cd move/icewell && sui move test --build-env testnet
```

`npm run e2e` plays the whole loop against a local network with real staking. It needs short epochs: `sui start --with-faucet --force-regenesis --epoch-duration-ms 12000`.

[`scripts/testnet.ts`](scripts/testnet.ts) has the steps that put Icewell on testnet.

## Good to know

- The contracts have tests but no audit. Use test coins.
- The first 31 blocks are examples and tests of ours, so that the valley is not empty.
- On testnet the well pays out to an address of ours. On mainnet it should be the Lofi Foundation's, if they want it.
- LOFI only exists on mainnet, so the page hands out a worthless test coin with that name.
- Staking on testnet earns about 0.1% a year, so the meltwater of a small block is counted in MIST.

## License and credits

The code and the art made for this project are under the [MIT License](LICENSE). [Climate Crisis](https://github.com/dancoull/ClimateCrisis) and [Geologica](https://github.com/googlefonts/geologica) are under the SIL Open Font License. three.js and React are MIT, the Mysten Labs SDKs Apache 2.0. LOFI and the Mystic Yeti pictures belong to their creators.
