#[test_only]
module icewell::ice_tests;

use icewell::ice::{Self, Ice};
use icewell::ice_age::IceAge;
use icewell::well::{Self, Well, WellKey};
use std::unit_test::assert_eq;
use sui::balance;
use sui::clock;
use sui::coin::{Self, Coin};
use sui::sui::SUI;
use sui::test_scenario::{Self as ts, Scenario};

public struct FISH() has drop;

const MAKER: address = @0xA;
const FRIEND: address = @0xB;
const STRANGER: address = @0xC;
const WELL: address = @0xD;

const START: u64 = 1_800_000_000_000;
const DAY: u64 = 86_400_000;

#[test]
fun freezing_records_the_terms() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, FRIEND, 1_000, 30);

    test.next_tx(STRANGER);
    let well = test.take_shared<Well>();
    let ice = test.take_shared<Ice<SUI>>();
    assert_eq!(ice.number(), 1);
    assert_eq!(object::id_address(&ice), well.block_address(1));
    assert_eq!(ice.maker(), MAKER);
    assert_eq!(ice.receiver(), FRIEND);
    assert_eq!(ice.amount(), 5_000);
    assert_eq!(ice.share_bps(), 1_000);
    assert_eq!(ice.frozen_at(), START);
    assert_eq!(ice.thaws_at(), START + 30 * DAY);
    assert_eq!(ice.promise(), "I will not sell in 2027");
    assert_eq!(ice.note(), b"sealed");
    assert_eq!(ice.yeti(), 758);
    assert!(ice.is_frozen());
    assert!(!ice.is_staked());
    assert_eq!(well.blocks(), 1);
    ts::return_shared(ice);
    ts::return_shared(well);
    test.end();
}

#[test]
fun every_block_has_its_own_number_and_address() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 1, MAKER, 100, 1);
    freeze_some<FISH>(&mut test, 2, MAKER, 100, 1);
    freeze_some<SUI>(&mut test, 3, MAKER, 100, 1);

    let well = test.take_shared<Well>();
    assert_eq!(well.blocks(), 3);
    vector[1, 2, 3].zip_do!(vector[1, 0, 3], |number, amount| {
        let id = well.block_address(number).to_id();
        if (amount == 0) {
            let ice = test.take_shared_by_id<Ice<FISH>>(id);
            assert_eq!(ice.number(), number);
            ts::return_shared(ice);
        } else {
            let ice = test.take_shared_by_id<Ice<SUI>>(id);
            assert_eq!(ice.number(), number);
            assert_eq!(ice.amount(), amount);
            ts::return_shared(ice);
        }
    });
    ts::return_shared(well);
    test.end();
}

#[test]
fun anyone_can_thaw_and_the_receiver_gets_everything() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, FRIEND, 5_000, 30);
    wait_until(&mut test, STRANGER, 45 * DAY);
    thaw<SUI>(&mut test);

    test.next_tx(STRANGER);
    assert_eq!(paid<SUI>(&test, FRIEND), 5_000);
    assert_eq!(paid<SUI>(&test, MAKER), 0);
    assert_eq!(paid<SUI>(&test, STRANGER), 0);
    assert_eq!(paid<SUI>(&test, WELL), 0);

    let age = test.take_from_address<IceAge>(MAKER);
    assert_eq!(age.number(), 1);
    assert_eq!(age.amount(), 5_000);
    assert_eq!(age.days(), 30);
    ts::return_to_address(MAKER, age);

    let ice = test.take_shared<Ice<SUI>>();
    assert!(ice.was_kept());
    assert!(!ice.is_frozen());
    assert_eq!(ice.water(), 0);
    ts::return_shared(ice);

    let well = test.take_shared<Well>();
    assert_eq!(well.kept(), 1);
    assert_eq!(well.cracked(), 0);
    assert_eq!(well.water<SUI>(), 0);
    ts::return_shared(well);
    test.end();
}

#[test]
fun meltwater_goes_to_the_well_when_the_promise_is_kept() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, MAKER, 1_000, 30);
    melt<SUI>(&mut test, 70);
    wait_until(&mut test, MAKER, 30 * DAY);
    thaw<SUI>(&mut test);

    test.next_tx(MAKER);
    assert_eq!(paid<SUI>(&test, MAKER), 5_000);
    assert_eq!(paid<SUI>(&test, WELL), 70);
    let ice = test.take_shared<Ice<SUI>>();
    assert_eq!(ice.water(), 70);
    ts::return_shared(ice);
    test.end();
}

#[test]
fun cracking_costs_the_share_and_the_meltwater() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, FRIEND, 1_000, 30);
    melt<SUI>(&mut test, 70);
    wait_until(&mut test, MAKER, DAY);
    crack<SUI>(&mut test);

    test.next_tx(MAKER);
    assert_eq!(paid<SUI>(&test, MAKER), 4_500);
    assert_eq!(paid<SUI>(&test, FRIEND), 0);
    assert_eq!(paid<SUI>(&test, WELL), 570);
    assert!(!ts::has_most_recent_for_address<IceAge>(MAKER));

    let ice = test.take_shared<Ice<SUI>>();
    assert!(!ice.is_frozen());
    assert!(!ice.was_kept());
    assert_eq!(ice.water(), 570);
    ts::return_shared(ice);

    let well = test.take_shared<Well>();
    assert_eq!(well.kept(), 0);
    assert_eq!(well.cracked(), 1);
    assert_eq!(well.water<SUI>(), 570);
    ts::return_shared(well);
    test.end();
}

#[test]
fun ice_can_be_cracked_until_the_last_moment() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, MAKER, 1_000, 30);
    wait_until(&mut test, MAKER, 30 * DAY - 1);
    crack<SUI>(&mut test);
    test.end();
}

#[test]
fun water_is_counted_per_coin() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 1_000, MAKER, 5_000, 1);
    crack<SUI>(&mut test);
    test.next_tx(MAKER);
    freeze_some<FISH>(&mut test, 1_000, MAKER, 1_000, 1);
    crack<FISH>(&mut test);
    test.next_tx(MAKER);
    let first = freeze_some<SUI>(&mut test, 200, MAKER, 5_000, 1);
    crack_number<SUI>(&mut test, first);

    test.next_tx(MAKER);
    let well = test.take_shared<Well>();
    assert_eq!(well.water<SUI>(), 600);
    assert_eq!(well.water<FISH>(), 100);
    ts::return_shared(well);
    test.end();
}

#[test]
fun a_share_too_small_to_count_leaves_no_empty_coin() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 99, MAKER, 100, 1);
    crack<SUI>(&mut test);

    test.next_tx(MAKER);
    assert_eq!(paid<SUI>(&test, MAKER), 99);
    assert!(!ts::has_most_recent_for_address<Coin<SUI>>(WELL));
    test.end();
}

#[test]
fun the_largest_amount_does_not_overflow() {
    let mut test = valley();
    let all = std::u64::max_value!();
    freeze_some<FISH>(&mut test, all, MAKER, 5_000, 1);
    crack<FISH>(&mut test);

    test.next_tx(MAKER);
    assert_eq!(paid<FISH>(&test, WELL), all / 2);
    assert_eq!(paid<FISH>(&test, MAKER), all - all / 2);
    test.end();
}

#[random_test]
fun nothing_is_lost_or_made_up(amount: u32, share: u16, melted: u16, keep: bool) {
    let amount = amount as u64 + 1;
    let share = share as u64 % 4_901 + 100;
    let melted = melted as u64;
    let mut test = valley();
    freeze_some<SUI>(&mut test, amount, FRIEND, share, 1);
    melt<SUI>(&mut test, melted);

    if (keep) {
        wait_until(&mut test, MAKER, DAY);
        thaw<SUI>(&mut test);
        test.next_tx(MAKER);
        assert_eq!(paid<SUI>(&test, FRIEND), amount);
        assert_eq!(paid<SUI>(&test, WELL), melted);
    } else {
        crack<SUI>(&mut test);
        test.next_tx(MAKER);
        let poured = paid<SUI>(&test, WELL);
        assert_eq!(poured, amount * share / 10_000 + melted);
        assert_eq!(poured + paid<SUI>(&test, MAKER), amount + melted);
    };
    test.end();
}

#[test, expected_failure(abort_code = ice::EStillFrozen)]
fun thawing_early_aborts() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, MAKER, 1_000, 30);
    wait_until(&mut test, MAKER, 30 * DAY - 1);
    thaw<SUI>(&mut test);
    abort
}

#[test, expected_failure(abort_code = ice::EDayHasCome)]
fun cracking_on_the_day_aborts() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, MAKER, 1_000, 30);
    wait_until(&mut test, MAKER, 30 * DAY);
    crack<SUI>(&mut test);
    abort
}

#[test, expected_failure(abort_code = ice::ENotMaker)]
fun a_stranger_cannot_crack() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, MAKER, 1_000, 30);
    test.next_tx(STRANGER);
    crack<SUI>(&mut test);
    abort
}

#[test, expected_failure(abort_code = ice::ENotMaker)]
fun the_receiver_cannot_crack() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, FRIEND, 1_000, 30);
    test.next_tx(FRIEND);
    crack<SUI>(&mut test);
    abort
}

#[test, expected_failure(abort_code = ice::EAlreadyOver)]
fun thawing_twice_aborts() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, MAKER, 1_000, 30);
    wait_until(&mut test, MAKER, 30 * DAY);
    thaw<SUI>(&mut test);
    test.next_tx(MAKER);
    thaw<SUI>(&mut test);
    abort
}

#[test, expected_failure(abort_code = ice::EAlreadyOver)]
fun thawing_cracked_ice_aborts() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, MAKER, 1_000, 30);
    crack<SUI>(&mut test);
    wait_until(&mut test, MAKER, 30 * DAY);
    thaw<SUI>(&mut test);
    abort
}

#[test, expected_failure(abort_code = ice::EAlreadyOver)]
fun cracking_twice_aborts() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, MAKER, 1_000, 30);
    crack<SUI>(&mut test);
    test.next_tx(MAKER);
    crack<SUI>(&mut test);
    abort
}

#[test, expected_failure(abort_code = ice::ENothingToFreeze)]
fun freezing_nothing_aborts() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 0, MAKER, 1_000, 30);
    abort
}

#[test, expected_failure(abort_code = ice::EDayOutOfRange)]
fun a_day_in_the_past_aborts() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, MAKER, 1_000, 0);
    abort
}

#[test, expected_failure(abort_code = ice::EDayOutOfRange)]
fun more_than_ten_years_aborts() {
    let mut test = valley();
    freeze_some<SUI>(&mut test, 5_000, MAKER, 1_000, 3_653);
    abort
}

#[test, expected_failure(abort_code = ice::EShareOutOfRange)]
fun a_share_under_one_percent_aborts() {
    ice::terms(MAKER, 99, START, "", b"", 0);
}

#[test, expected_failure(abort_code = ice::EShareOutOfRange)]
fun a_share_over_half_aborts() {
    ice::terms(MAKER, 5_001, START, "", b"", 0);
}

#[test, expected_failure(abort_code = ice::EPromiseTooLong)]
fun a_long_promise_aborts() {
    ice::terms(MAKER, 100, START, vector::tabulate!(281, |_| 65).to_string(), b"", 0);
}

#[test, expected_failure(abort_code = ice::ENoteTooLong)]
fun a_long_note_aborts() {
    ice::terms(MAKER, 100, START, "", vector::tabulate!(4_097, |_| 65), 0);
}

#[test, expected_failure(abort_code = well::ENoRecipient)]
fun a_well_without_a_recipient_aborts() {
    let mut test = ts::begin(MAKER);
    well::init_for_testing(test.ctx());
    test.next_tx(MAKER);
    let key = test.take_from_sender<WellKey>();
    well::open(key, @0x0, test.ctx());
    abort
}

/// A fresh valley with an open well. The clock reads START in the transaction it returns with.
fun valley(): Scenario {
    let mut test = ts::begin(MAKER);
    well::init_for_testing(test.ctx());
    test.next_tx(MAKER);
    let key = test.take_from_sender<WellKey>();
    well::open(key, WELL, test.ctx());
    wait_until(&mut test, MAKER, 0);
    test
}

/// Starts a transaction from `sender` at `START + ms` sharp.
fun wait_until(test: &mut Scenario, sender: address, ms: u64) {
    test.next_tx(sender);
    let context = test.ctx_builder().set_clock_timestamp(START + ms);
    test.next_with_context(context);
}

/// Freezes as MAKER and returns the number of the new block.
fun freeze_some<T>(
    test: &mut Scenario,
    amount: u64,
    receiver: address,
    share_bps: u64,
    days: u64,
): u64 {
    let mut well = test.take_shared<Well>();
    let day = clock::borrow().timestamp_ms() + days * DAY;
    let terms = ice::terms(receiver, share_bps, day, "I will not sell in 2027", b"sealed", 758);
    let coin = coin::mint_for_testing<T>(amount, test.ctx());
    ice::freeze_coin(&mut well, coin, terms, test.ctx());
    let number = well.blocks();
    ts::return_shared(well);
    test.next_tx(MAKER);
    number
}

fun melt<T>(test: &mut Scenario, amount: u64) {
    let mut ice = test.take_shared<Ice<T>>();
    ice.add_meltwater_for_testing(balance::create_for_testing(amount));
    ts::return_shared(ice);
    test.next_tx(MAKER);
}

fun thaw<T>(test: &mut Scenario) {
    let mut well = test.take_shared<Well>();
    let mut ice = test.take_shared<Ice<T>>();
    ice.thaw(&mut well, test.ctx());
    ts::return_shared(ice);
    ts::return_shared(well);
}

fun crack<T>(test: &mut Scenario) {
    let mut well = test.take_shared<Well>();
    let mut ice = test.take_shared<Ice<T>>();
    ice.crack(&mut well, test.ctx());
    ts::return_shared(ice);
    ts::return_shared(well);
}

fun crack_number<T>(test: &mut Scenario, number: u64) {
    let mut well = test.take_shared<Well>();
    let mut ice = test.take_shared_by_id<Ice<T>>(well.block_address(number).to_id());
    ice.crack(&mut well, test.ctx());
    ts::return_shared(ice);
    ts::return_shared(well);
}

/// Everything `who` has been paid in coin `T` so far.
fun paid<T>(test: &Scenario, who: address): u64 {
    ts::ids_for_address<Coin<T>>(who).fold!(0, |sum, id| {
        let coin = test.take_from_address_by_id<Coin<T>>(who, id);
        let value = coin.value();
        ts::return_to_address(who, coin);
        sum + value
    })
}
