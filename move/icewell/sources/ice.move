/// A block of ice holds coins behind a promise. Keep the promise and all of them come back. Break it
/// and the share agreed on at the start goes to the well.
module icewell::ice;

use icewell::ice_age;
use icewell::well::Well;
use std::string::String;
use std::type_name::{Self, TypeName};
use sui::balance::{Self, Balance};
use sui::clock;
use sui::coin::{Self, Coin};
use sui::event;
use sui::sui::SUI;
use sui_system::staking_pool::StakedSui;
use sui_system::sui_system::SuiSystemState;

#[error(code = 0)]
const EShareOutOfRange: vector<u8> = b"The share for the well has to be between 1% and 50%.";
#[error(code = 1)]
const EPromiseTooLong: vector<u8> = b"The promise is too long.";
#[error(code = 2)]
const ENoteTooLong: vector<u8> = b"The sealed note is too long.";
#[error(code = 3)]
const ENothingToFreeze: vector<u8> = b"There is nothing to freeze.";
#[error(code = 4)]
const EDayOutOfRange: vector<u8> = b"The day has to be between 10 seconds and 10 years away.";
#[error(code = 5)]
const EStillFrozen: vector<u8> = b"The day has not come yet.";
#[error(code = 6)]
const EDayHasCome: vector<u8> = b"The day has come, thaw the ice instead and lose nothing.";
#[error(code = 7)]
const ENotMaker: vector<u8> = b"Only the maker of the promise can break it.";
#[error(code = 8)]
const EAlreadyOver: vector<u8> = b"This ice has already been thawed or cracked.";
#[error(code = 9)]
const EStaked: vector<u8> = b"The coins in this ice are staked, use the staked version.";
#[error(code = 10)]
const ENotStaked: vector<u8> = b"The coins in this ice are not staked.";

const MIN_SHARE_BPS: u64 = 100;
const MAX_SHARE_BPS: u64 = 5_000;
const MAX_PROMISE_BYTES: u64 = 280;
const MAX_NOTE_BYTES: u64 = 4_096;
const MIN_FREEZE_MS: u64 = 10_000;
const MAX_FREEZE_MS: u64 = 315_576_000_000;

public struct Ice<phantom T> has key {
    id: UID,
    number: u64,
    maker: address,
    /// Gets the coins when the promise is kept. The maker, or whoever the ice is a present for.
    receiver: address,
    amount: u64,
    share_bps: u64,
    frozen_at: u64,
    thaws_at: u64,
    promise: String,
    /// Encrypted for `icewell::note`, empty if there is none.
    note: vector<u8>,
    /// Number of the Mystic Yeti whose picture is shown in the ice, 0 for none. The collection lives
    /// on mainnet, so nothing here says who owns it.
    yeti: u64,
    state: State,
    /// The coins are in exactly one of these two while the ice is frozen.
    coins: Balance<T>,
    stake: Option<StakedSui>,
}

public enum State has copy, drop, store {
    Frozen,
    Kept { at: u64, water: u64 },
    Cracked { at: u64, water: u64 },
}

/// What the maker agrees to. Built first in the transaction, then handed to one of the freeze functions.
public struct Terms has copy, drop {
    receiver: address,
    share_bps: u64,
    thaws_at: u64,
    promise: String,
    note: vector<u8>,
    yeti: u64,
}

public struct IceFrozen has copy, drop {
    number: u64,
    coin: TypeName,
    maker: address,
    receiver: address,
    amount: u64,
    share_bps: u64,
    thaws_at: u64,
}

public struct IceThawed has copy, drop {
    number: u64,
    coin: TypeName,
    receiver: address,
    amount: u64,
    water: u64,
}

public struct IceCracked has copy, drop {
    number: u64,
    coin: TypeName,
    maker: address,
    returned: u64,
    water: u64,
}

public fun terms(
    receiver: address,
    share_bps: u64,
    thaws_at: u64,
    promise: String,
    note: vector<u8>,
    yeti: u64,
): Terms {
    assert!(share_bps >= MIN_SHARE_BPS && share_bps <= MAX_SHARE_BPS, EShareOutOfRange);
    assert!(promise.length() <= MAX_PROMISE_BYTES, EPromiseTooLong);
    assert!(note.length() <= MAX_NOTE_BYTES, ENoteTooLong);
    Terms { receiver, share_bps, thaws_at, promise, note, yeti }
}

/// Freezes any coin as it is.
public fun freeze_coin<T>(
    well: &mut Well,
    coin: Coin<T>,
    terms: Terms,
    ctx: &mut TxContext,
) {
    let amount = coin.value();
    form(well, amount, coin.into_balance(), option::none(), terms, ctx)
}

/// Freezes SUI and stakes it with `validator` until the ice is thawed or cracked. The network needs
/// at least 1 SUI for a stake, smaller amounts go through `freeze_coin`.
public fun freeze_sui(
    well: &mut Well,
    system: &mut SuiSystemState,
    coin: Coin<SUI>,
    validator: address,
    terms: Terms,
    ctx: &mut TxContext,
) {
    let amount = coin.value();
    let stake = system.request_add_stake_non_entry(coin, validator, ctx);
    form<SUI>(well, amount, balance::zero(), option::some(stake), terms, ctx)
}

/// From `thaws_at` on anyone can thaw the ice. The coins go to the receiver, whoever calls this.
public fun thaw<T>(self: &mut Ice<T>, well: &mut Well, ctx: &mut TxContext) {
    let coins = self.take_coins();
    self.keep(well, coins, ctx)
}

public fun thaw_staked(
    self: &mut Ice<SUI>,
    well: &mut Well,
    system: &mut SuiSystemState,
    ctx: &mut TxContext,
) {
    let coins = self.take_stake(system, ctx);
    self.keep(well, coins, ctx)
}

/// The maker can get out at any time before the day, for the agreed share.
public fun crack<T>(self: &mut Ice<T>, well: &mut Well, ctx: &mut TxContext) {
    let coins = self.take_coins();
    self.give_up(well, coins, ctx)
}

public fun crack_staked(
    self: &mut Ice<SUI>,
    well: &mut Well,
    system: &mut SuiSystemState,
    ctx: &mut TxContext,
) {
    let coins = self.take_stake(system, ctx);
    self.give_up(well, coins, ctx)
}

public fun number<T>(self: &Ice<T>): u64 { self.number }

public fun maker<T>(self: &Ice<T>): address { self.maker }

public fun receiver<T>(self: &Ice<T>): address { self.receiver }

public fun amount<T>(self: &Ice<T>): u64 { self.amount }

public fun share_bps<T>(self: &Ice<T>): u64 { self.share_bps }

public fun frozen_at<T>(self: &Ice<T>): u64 { self.frozen_at }

public fun thaws_at<T>(self: &Ice<T>): u64 { self.thaws_at }

public fun promise<T>(self: &Ice<T>): String { self.promise }

public fun note<T>(self: &Ice<T>): vector<u8> { self.note }

public fun yeti<T>(self: &Ice<T>): u64 { self.yeti }

public fun is_staked<T>(self: &Ice<T>): bool { self.stake.is_some() }

public fun is_frozen<T>(self: &Ice<T>): bool {
    match (&self.state) {
        State::Frozen => true,
        _ => false,
    }
}

public fun was_kept<T>(self: &Ice<T>): bool {
    match (&self.state) {
        State::Kept { .. } => true,
        _ => false,
    }
}

/// Water this ice has given to the well.
public fun water<T>(self: &Ice<T>): u64 {
    match (&self.state) {
        State::Frozen => 0,
        State::Kept { water, .. } => *water,
        State::Cracked { water, .. } => *water,
    }
}

fun form<T>(
    well: &mut Well,
    amount: u64,
    coins: Balance<T>,
    stake: Option<StakedSui>,
    terms: Terms,
    ctx: &TxContext,
) {
    let now = clock::borrow().timestamp_ms();
    let Terms { receiver, share_bps, thaws_at, promise, note, yeti } = terms;
    assert!(amount > 0, ENothingToFreeze);
    assert!(
        thaws_at >= now + MIN_FREEZE_MS && thaws_at <= now + MAX_FREEZE_MS,
        EDayOutOfRange,
    );

    let maker = ctx.sender();
    let (number, id) = well.claim_block();
    event::emit(IceFrozen {
        number,
        coin: type_name::with_defining_ids<T>(),
        maker,
        receiver,
        amount,
        share_bps,
        thaws_at,
    });
    transfer::share_object(Ice {
        id,
        number,
        maker,
        receiver,
        amount,
        share_bps,
        frozen_at: now,
        thaws_at,
        promise,
        note,
        yeti,
        state: State::Frozen,
        coins,
        stake,
    });
}

fun take_coins<T>(self: &mut Ice<T>): Balance<T> {
    assert!(self.is_frozen(), EAlreadyOver);
    assert!(self.stake.is_none(), EStaked);
    self.coins.withdraw_all()
}

fun take_stake(
    self: &mut Ice<SUI>,
    system: &mut SuiSystemState,
    ctx: &mut TxContext,
): Balance<SUI> {
    assert!(self.is_frozen(), EAlreadyOver);
    assert!(self.stake.is_some(), ENotStaked);
    system.request_withdraw_stake_non_entry(self.stake.extract(), ctx)
}

/// Pays the receiver in full. Whatever `coins` holds on top of the frozen amount is meltwater.
fun keep<T>(
    self: &mut Ice<T>,
    well: &mut Well,
    mut coins: Balance<T>,
    ctx: &mut TxContext,
) {
    let now = clock::borrow().timestamp_ms();
    assert!(now >= self.thaws_at, EStillFrozen);

    let back = coins.split(self.amount);
    let water = coins.value();
    self.state = State::Kept { at: now, water };
    well.count_kept();
    well.pour(coins, ctx);
    transfer::public_transfer(coin::from_balance(back, ctx), self.receiver);

    let coin = type_name::with_defining_ids<T>();
    ice_age::award(
        self.maker,
        self.number,
        self.promise,
        coin,
        self.amount,
        self.frozen_at,
        self.thaws_at,
        ctx,
    );
    event::emit(IceThawed {
        number: self.number,
        coin,
        receiver: self.receiver,
        amount: self.amount,
        water,
    });
}

/// Pays the maker everything but the agreed share, and pours the share and the meltwater.
fun give_up<T>(
    self: &mut Ice<T>,
    well: &mut Well,
    mut coins: Balance<T>,
    ctx: &mut TxContext,
) {
    let now = clock::borrow().timestamp_ms();
    assert!(ctx.sender() == self.maker, ENotMaker);
    assert!(now < self.thaws_at, EDayHasCome);

    let share = ((self.amount as u128) * (self.share_bps as u128) / 10_000) as u64;
    let returned = self.amount - share;
    let back = coins.split(returned);
    let water = coins.value();
    self.state = State::Cracked { at: now, water };
    well.count_cracked();
    well.pour(coins, ctx);
    transfer::public_transfer(coin::from_balance(back, ctx), self.maker);

    event::emit(IceCracked {
        number: self.number,
        coin: type_name::with_defining_ids<T>(),
        maker: self.maker,
        returned,
        water,
    });
}

/// Stands in for staking rewards, which cannot be produced in unit tests.
#[test_only]
public fun add_meltwater_for_testing<T>(self: &mut Ice<T>, water: Balance<T>) {
    self.coins.join(water);
}
