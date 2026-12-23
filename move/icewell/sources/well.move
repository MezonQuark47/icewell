/// The well at the foot of the glacier. Water never rests here: it is counted and paid out to one
/// fixed address in the same transaction.
module icewell::well;

use sui::balance::Balance;
use sui::coin;
use sui::derived_object;
use sui::dynamic_field as field;
use sui::event;

#[error(code = 0)]
const ENoRecipient: vector<u8> = b"The well needs an address to pay out to.";

/// Handed to the publisher once. Opening the well destroys it, so nobody can redirect the water.
public struct WellKey has key { id: UID }

public struct Well has key {
    id: UID,
    recipient: address,
    /// Blocks frozen so far, which is also the number of the newest one.
    blocks: u64,
    kept: u64,
    cracked: u64,
}

/// Key of the dynamic field that counts the water received in coin `T`. The count is a `u128`, so it
/// cannot run over and get in the way of a payment.
public struct Water<phantom T>() has copy, drop, store;

public struct WellOpened has copy, drop {
    well: ID,
    recipient: address,
}

fun init(ctx: &mut TxContext) {
    transfer::transfer(WellKey { id: object::new(ctx) }, ctx.sender());
}

/// Opens the only well there will ever be. `recipient` is final.
public fun open(key: WellKey, recipient: address, ctx: &mut TxContext) {
    assert!(recipient != @0x0, ENoRecipient);
    let WellKey { id } = key;
    id.delete();

    let well = Well { id: object::new(ctx), recipient, blocks: 0, kept: 0, cracked: 0 };
    event::emit(WellOpened { well: object::id(&well), recipient });
    transfer::share_object(well);
}

/// The next block number and the address that belongs to it.
public(package) fun claim_block(self: &mut Well): (u64, UID) {
    self.blocks = self.blocks + 1;
    (self.blocks, derived_object::claim(&mut self.id, self.blocks))
}

public(package) fun count_kept(self: &mut Well) {
    self.kept = self.kept + 1;
}

public(package) fun count_cracked(self: &mut Well) {
    self.cracked = self.cracked + 1;
}

public(package) fun pour<T>(self: &mut Well, water: Balance<T>, ctx: &mut TxContext) {
    let drops = water.value() as u128;
    if (drops == 0) {
        water.destroy_zero();
        return
    };
    if (field::exists(&self.id, Water<T>())) {
        let total: &mut u128 = field::borrow_mut(&mut self.id, Water<T>());
        *total = *total + drops;
    } else {
        field::add(&mut self.id, Water<T>(), drops);
    };
    transfer::public_transfer(coin::from_balance(water, ctx), self.recipient);
}

public fun recipient(self: &Well): address { self.recipient }

public fun blocks(self: &Well): u64 { self.blocks }

public fun kept(self: &Well): u64 { self.kept }

public fun cracked(self: &Well): u64 { self.cracked }

/// Everything the well has received in coin `T`.
public fun water<T>(self: &Well): u128 {
    if (field::exists(&self.id, Water<T>())) *field::borrow(&self.id, Water<T>()) else 0
}

/// Address of block `number`, whether or not it has been frozen yet.
public fun block_address(self: &Well, number: u64): address {
    derived_object::derive_address(object::id(self), number)
}

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) { init(ctx) }
