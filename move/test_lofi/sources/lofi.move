/// A worthless stand-in for LOFI, which only exists on mainnet. Anyone can take some from the tap.
module test_lofi::lofi;

use sui::coin::{Coin, TreasuryCap};
use sui::coin_registry;

public struct LOFI() has drop;

public struct Tap has key {
    id: UID,
    treasury: TreasuryCap<LOFI>,
}

const DECIMALS: u8 = 9;
const SIP: u64 = 1_000_000_000_000;

fun init(otw: LOFI, ctx: &mut TxContext) {
    let (currency, treasury) = coin_registry::new_currency_with_otw(
        otw,
        DECIMALS,
        "tLOFI",
        "Test LOFI",
        "Test coin of Icewell. It has no value and is not the real LOFI.",
        "",
        ctx,
    );
    transfer::public_transfer(currency.finalize(ctx), ctx.sender());
    transfer::share_object(Tap { id: object::new(ctx), treasury });
}

/// 1,000 test LOFI.
public fun sip(tap: &mut Tap, ctx: &mut TxContext): Coin<LOFI> {
    tap.treasury.mint(SIP, ctx)
}
