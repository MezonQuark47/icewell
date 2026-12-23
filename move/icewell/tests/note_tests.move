#[test_only]
module icewell::note_tests;

use icewell::note;
use sui::bcs;
use sui::clock;
use sui::test_scenario as ts;

const READER: address = @0xA;
const OPENS_AT: u64 = 1_800_000_000_000;

#[test]
fun a_public_note_opens_for_everyone_at_the_moment() {
    ask(key_id(false, OPENS_AT, vector[]), OPENS_AT, @0xB);
}

#[test, expected_failure(abort_code = note::EStillSealed)]
fun a_public_note_stays_sealed_until_then() {
    ask(key_id(false, OPENS_AT, vector[]), OPENS_AT - 1, READER);
}

#[test]
fun a_private_note_opens_for_its_reader() {
    ask(key_id(true, OPENS_AT, reader()), OPENS_AT, READER);
}

#[test, expected_failure(abort_code = note::EStillSealed)]
fun a_private_note_stays_sealed_for_its_reader_until_then() {
    ask(key_id(true, OPENS_AT, reader()), OPENS_AT - 1, READER);
}

#[test, expected_failure(abort_code = note::ENotReader)]
fun a_private_note_never_opens_for_others() {
    ask(key_id(true, OPENS_AT, reader()), OPENS_AT, @0xB);
}

#[test, expected_failure(abort_code = note::EBadKeyId)]
fun a_private_note_cannot_pass_as_public() {
    ask(key_id(false, OPENS_AT, reader()), OPENS_AT, @0xB);
}

#[test, expected_failure]
fun a_short_key_id_aborts() {
    ask(vector[0, 1, 2], OPENS_AT, READER);
}

fun key_id(is_private: bool, opens_at: u64, reader: vector<u8>): vector<u8> {
    let mut id = bcs::to_bytes(&is_private);
    id.append(bcs::to_bytes(&opens_at));
    id.append(reader);
    id
}

fun reader(): vector<u8> {
    let reader = READER;
    bcs::to_bytes(&reader)
}

fun ask(id: vector<u8>, now: u64, sender: address) {
    let mut test = ts::begin_with_context(ts::ctx_builder_from_sender(sender).set_clock_timestamp(now));
    note::approve_for_testing(id, clock::borrow(), test.ctx());
    test.end();
}
