import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createNativeSmartScrollController,
  streamBlockKeyExtractor,
  toScrollMetrics,
  type NativeScrollEventLike,
} from "../src/scroll.ts";

function makeEvent(y: number, contentHeight = 1200, viewportHeight = 600): NativeScrollEventLike {
  return {
    nativeEvent: {
      contentOffset: { y },
      contentSize: { height: contentHeight },
      layoutMeasurement: { height: viewportHeight },
    },
  };
}

test("toScrollMetrics normalizes React Native scroll events", () => {
  assert.deepEqual(toScrollMetrics(makeEvent(550, 1200, 600)), {
    scrollTop: 550,
    scrollHeight: 1200,
    clientHeight: 600,
  });
});

test("createNativeSmartScrollController yields on scroll up and re-pins near bottom", () => {
  const scroll = createNativeSmartScrollController(48);
  assert.equal(scroll.isPinned(), true);

  assert.equal(scroll.onScroll(makeEvent(600)), true);
  assert.equal(scroll.onScroll(makeEvent(450)), false);
  assert.equal(scroll.isPinned(), false);

  assert.equal(scroll.onScroll(makeEvent(500)), false);
  assert.equal(scroll.onScroll(makeEvent(570)), true);

  scroll.unpin();
  assert.equal(scroll.isPinned(), false);
  scroll.pinToBottom();
  assert.equal(scroll.isPinned(), true);
  scroll.reset();
  assert.equal(scroll.isPinned(), true);
});

test("streamBlockKeyExtractor returns block id", () => {
  assert.equal(streamBlockKeyExtractor({ id: "block-3" }), "block-3");
});
