/// Decides when a sealed note may be opened. Seal's key servers run `seal_approve` before they hand out
/// a key, and the moment is part of the key id itself, so no later transaction can bring it forward.
///
/// Key ids are BCS bytes:
///   false, opens_at            everyone can read the note from that moment on
///   true, opens_at, reader     only `reader` can
///
/// The clock is an input here because that is the shape Seal documents for time locks.
module icewell::note;

use sui::bcs;
use sui::clock::Clock;

#[error(code = 0)]
const EStillSealed: vector<u8> = b"This note opens later.";
#[error(code = 1)]
const ENotReader: vector<u8> = b"This note is for somebody else.";
#[error(code = 2)]
const EBadKeyId: vector<u8> = b"This is not a key id of a note.";

entry fun seal_approve(id: vector<u8>, clock: &Clock, ctx: &TxContext) {
    let mut key = bcs::new(id);
    let is_private = key.peel_bool();
    let opens_at = key.peel_u64();
    assert!(clock.timestamp_ms() >= opens_at, EStillSealed);
    if (is_private) assert!(key.peel_address() == ctx.sender(), ENotReader);
    assert!(key.into_remainder_bytes().is_empty(), EBadKeyId);
}

#[test_only]
public fun approve_for_testing(id: vector<u8>, clock: &Clock, ctx: &TxContext) {
    seal_approve(id, clock, ctx)
}
