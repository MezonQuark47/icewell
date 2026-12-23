/// Proof of a kept promise. It has no `store` and nothing here moves it, so it stays with the person
/// who earned it. How much an age is worth is up to whoever reads it: the amount and the time are in it.
module icewell::ice_age;

use std::string::String;
use std::type_name::TypeName;
use sui::package;

public struct ICE_AGE() has drop;

public struct IceAge has key {
    id: UID,
    /// Number of the ice it came from.
    number: u64,
    promise: String,
    coin: TypeName,
    amount: u64,
    frozen_at: u64,
    thaws_at: u64,
    /// Whole days promised. Thawing late does not add to them.
    days: u64,
}

const DAY_MS: u64 = 86_400_000;

fun init(otw: ICE_AGE, ctx: &mut TxContext) {
    package::claim_and_keep(otw, ctx);
}

public(package) fun award(
    maker: address,
    number: u64,
    promise: String,
    coin: TypeName,
    amount: u64,
    frozen_at: u64,
    thaws_at: u64,
    ctx: &mut TxContext,
) {
    let days = (thaws_at - frozen_at) / DAY_MS;
    let id = object::new(ctx);
    transfer::transfer(IceAge { id, number, promise, coin, amount, frozen_at, thaws_at, days }, maker);
}

public fun number(self: &IceAge): u64 { self.number }

public fun amount(self: &IceAge): u64 { self.amount }

public fun days(self: &IceAge): u64 { self.days }
