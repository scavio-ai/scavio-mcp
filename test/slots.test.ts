import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../src/lib/errors.js";
import { busyAccounts, withSlot } from "../src/lib/slots.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The API's side: runs `cap` calls at once, refuses the rest. */
function api(cap: number, ms = 20) {
  const seen = { running: 0, most: 0, refused: 0, done: 0 };
  const call = async () => {
    if (seen.running >= cap) {
      seen.refused++;
      throw new ApiError(429, "Concurrency limit exceeded", undefined, undefined, { concurrency: cap });
    }
    seen.most = Math.max(seen.most, ++seen.running);
    await sleep(ms);
    seen.running--;
    return ++seen.done;
  };
  return { seen, call };
}

test("a burst over the cap all succeeds, with no more refusals than the burst itself", async () => {
  for (const cap of [1, 3]) {
    const { seen, call } = api(cap);
    await Promise.all(Array.from({ length: 8 }, () => withSlot(`burst-${cap}`, call)));
    assert.equal(seen.done, 8);
    assert.ok(seen.refused <= 8 - cap, `${seen.refused} refused`);
  }
  assert.equal(busyAccounts(), 0);
});

test("under the cap nothing waits, and one account never holds up another", async () => {
  const slow = api(1, 300);
  const first = Promise.all([withSlot("a", slow.call), withSlot("a", slow.call)]);
  const other = api(5);
  const started = Date.now();
  await Promise.all(Array.from({ length: 5 }, () => withSlot("b", other.call)));
  assert.ok(Date.now() - started < 200);
  assert.equal(other.seen.most, 5);
  await first;
});

test("a slot held elsewhere is retried, then the refusal is passed on once the wait is over", async () => {
  let refusals = 0;
  const refuse = async () => {
    refusals++;
    throw new ApiError(429, "Concurrency limit exceeded", undefined, undefined, { concurrency: 1 });
  };
  await assert.rejects(withSlot("held", refuse, 1300), /Concurrency limit/);
  assert.equal(refusals, 3); // at once, after 1 s, at the deadline
  let calls = 0;
  assert.equal(await withSlot("held", async () => (++calls === 1 ? refuse() : "ok"), 5000), "ok");
  assert.equal(busyAccounts(), 0);
});

test("other errors are never retried: the job limit, no credits, upstream failures", async () => {
  for (const err of [new ApiError(429, "Active job limit reached", undefined, undefined, { plan: "payg" }), new ApiError(402, "Insufficient credits"), new ApiError(502, "down"), new Error("network")]) {
    let calls = 0;
    await assert.rejects(withSlot("e", async () => { calls++; throw err; }), err);
    assert.equal(calls, 1);
  }
});

test("slots held by the customer's own scripts are retried without hammering the API, and taken once free", async () => {
  const seen = { refused: 0, done: 0 };
  let held = true;
  setTimeout(() => (held = false), 2500);
  const call = async () => {
    await sleep(10);
    if (held) {
      seen.refused++;
      throw new ApiError(429, "Concurrency limit exceeded", undefined, undefined, { concurrency: 5 });
    }
    return ++seen.done;
  };
  const started = Date.now();
  await Promise.all(Array.from({ length: 10 }, () => withSlot("scripts", call)));
  assert.equal(seen.done, 10);
  assert.ok(seen.refused <= 30, `${seen.refused} refused`);
  assert.ok(Date.now() - started < 6000);
});
