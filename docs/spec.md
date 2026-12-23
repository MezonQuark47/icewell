# Icewell

Freeze SUI or LOFI behind a promise. Keep the promise and every coin comes back. Break it and the share you agreed to fills a water well.

Entry for CLAY Hackathon III, December 2026.

## The loop

1. **Freeze.** Pick an amount, a day, and the share the well gets if you break the promise. Write the promise. Optionally seal a note inside that opens on the day, and pick who receives the coins.
2. **Wait.** From 1 SUI up the coins are staked with a Sui validator. What they earn is the meltwater, and it always belongs to the well.
3. **The day comes.** Anyone can wake the yeti. The full amount goes to the receiver, the meltwater goes to the well, the note opens, and the maker gets an Ice Age that cannot be transferred.
4. **Or crack it.** The maker can break the ice at any moment before the day. The agreed share and the meltwater go to the well, the rest comes back in the same transaction.

## Decisions

| Topic | Decision |
|---|---|
| Network | Sui testnet |
| Coins | SUI and LOFI (a test coin on testnet, since LOFI only exists on mainnet) |
| Time | 10 seconds to 10 years, so the whole loop can be tried in a minute |
| Share for the well | 1% to 50%, the page offers 5, 10 and 25 |
| Below 1 SUI | Held without staking, the network does not accept a smaller stake |
| Admin | None. The key that opens the well is destroyed when it opens, and the recipient can never change |
| Block numbers | Every block has a number, and its address is derived from the well and that number |
| Note | Encrypted with Seal, stored in the block itself. Readable by everyone or only by the receiver, decided when it is sealed |
| Running cost | None. Static page, public endpoints, no server and no API key |

## The scene

One valley at blue hour. A glacier holds every block of ice, a yeti asleep in each one. Meltwater runs down from it into a stone well, and the water level is the real total on chain. Freezing builds a block around a yeti, cracking sends a rush of water down the stream, and a kept promise wakes the yeti up. The picture of a Mystic Yeti can be frozen into a block.

## Left out on purpose

Raffles, points, a new token, a marketplace for campaigns, mainnet.
