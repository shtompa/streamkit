import { test } from "node:test";
import assert from "node:assert/strict";
import { createStreamParser } from "../../core/src/index.ts";
import {
  createSmartScrollController,
  createThinkingController,
  isNearBottom,
  splitSnapshotBlocks,
} from "../src/controllers.ts";

test("isNearBottom checks threshold distance accurately", () => {
  assert.equal(isNearBottom({ scrollTop: 500, scrollHeight: 1000, clientHeight: 500 }, 48), true);
  assert.equal(isNearBottom({ scrollTop: 460, scrollHeight: 1000, clientHeight: 500 }, 48), true);
  assert.equal(isNearBottom({ scrollTop: 400, scrollHeight: 1000, clientHeight: 500 }, 48), false);
});

test("createSmartScrollController yields on scroll up and resumes at bottom", () => {
  const scroll = createSmartScrollController(48);
  assert.equal(scroll.isPinned(), true);

  // Stay at bottom -> pinned
  assert.equal(scroll.onScroll({ scrollTop: 500, scrollHeight: 1000, clientHeight: 500 }), true);

  // User scrolls up -> immediately unpins
  assert.equal(scroll.onScroll({ scrollTop: 420, scrollHeight: 1000, clientHeight: 500 }), false);
  assert.equal(scroll.isPinned(), false);

  // Still away from bottom -> stays unpinned
  assert.equal(scroll.onScroll({ scrollTop: 430, scrollHeight: 1000, clientHeight: 500 }), false);

  // User scrolls back near bottom -> resumes pinning
  assert.equal(scroll.onScroll({ scrollTop: 470, scrollHeight: 1000, clientHeight: 500 }), true);
  assert.equal(scroll.isPinned(), true);

  // Explicit unpin + pinToBottom + reset
  scroll.unpin();
  assert.equal(scroll.isPinned(), false);
  scroll.pinToBottom();
  assert.equal(scroll.isPinned(), true);
  scroll.reset();
  assert.equal(scroll.isPinned(), true);
});

test("createThinkingController tracks collapse state and elapsed duration", () => {
  let time = 1000;
  const ctrl = createThinkingController(false, () => time);

  assert.deepEqual(ctrl.getState(), { isOpen: false, isThinking: false, elapsedMs: 0 });

  ctrl.start();
  time = 2400;
  assert.deepEqual(ctrl.getState(), { isOpen: false, isThinking: true, elapsedMs: 1400 });

  ctrl.toggle();
  assert.equal(ctrl.getState().isOpen, true);

  time = 3000;
  const stopped = ctrl.stop();
  assert.deepEqual(stopped, { isOpen: true, isThinking: false, elapsedMs: 2000 });

  time = 9000;
  assert.equal(ctrl.getState().elapsedMs, 2000);

  ctrl.reset();
  assert.deepEqual(ctrl.getState(), { isOpen: false, isThinking: false, elapsedMs: 0 });
});

test("splitSnapshotBlocks separates frozen and active slices cleanly", () => {
  const parser = createStreamParser();
  const s1 = parser.push("# Title\n\nActive para");
  const { frozen, active } = splitSnapshotBlocks(s1);

  assert.equal(frozen.length, 1);
  assert.equal(active.length, 1);
  assert.strictEqual(frozen[0], s1.blocks[0]);
  assert.equal(frozen[0].type, "heading");
  assert.equal(active[0].type, "paragraph");
});
