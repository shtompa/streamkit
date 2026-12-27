import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createStreamParser,
  type StreamBlock,
  type StreamParser,
  type StreamParserOptions,
  type StreamSnapshot,
} from "@streamkit/core";
import {
  createNativeSmartScrollController,
  streamBlockKeyExtractor,
  type NativeScrollEventLike,
} from "./scroll.ts";

export type UseNativeStreamMarkdownResult = {
  blocks: StreamBlock[];
  frozen: StreamBlock[];
  active: StreamBlock[];
  frozenCount: number;
  raw: string;
  isComplete: boolean;
  push: (chunk: string) => StreamSnapshot;
  finish: () => StreamSnapshot;
  reset: () => void;
  keyExtractor: (block: { id: string }) => string;
};

/**
 * React Native hook reusing `@streamkit/core`'s incremental block-freezing parser.
 * Pairs directly with `FlatList` via `keyExtractor` and `frozen`/`active` slices.
 */
export function useStreamMarkdown(
  source?: AsyncIterable<string> | null,
  options: StreamParserOptions = {},
): UseNativeStreamMarkdownResult {
  const parserRef = useRef<StreamParser | null>(null);
  if (!parserRef.current) {
    parserRef.current = createStreamParser({ parseInlines: options.parseInlines });
  }

  const [snapshot, setSnapshot] = useState<StreamSnapshot>(() => parserRef.current!.getSnapshot());

  const push = useCallback((chunk: string): StreamSnapshot => {
    const next = parserRef.current!.push(chunk);
    setSnapshot(next);
    return next;
  }, []);

  const finish = useCallback((): StreamSnapshot => {
    const next = parserRef.current!.finish();
    setSnapshot(next);
    return next;
  }, []);

  const reset = useCallback((): void => {
    parserRef.current!.reset();
    setSnapshot(parserRef.current!.getSnapshot());
  }, []);

  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    parserRef.current!.reset();
    setSnapshot(parserRef.current!.getSnapshot());

    (async () => {
      for await (const chunk of source) {
        if (cancelled) break;
        setSnapshot(parserRef.current!.push(chunk));
      }
      if (!cancelled) {
        setSnapshot(parserRef.current!.finish());
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [source]);

  const { frozen, active } = useMemo(
    () => ({
      frozen: snapshot.blocks.slice(0, snapshot.frozenCount),
      active: snapshot.blocks.slice(snapshot.frozenCount),
    }),
    [snapshot],
  );

  return {
    blocks: snapshot.blocks,
    frozen,
    active,
    frozenCount: snapshot.frozenCount,
    raw: snapshot.raw,
    isComplete: snapshot.isComplete,
    push,
    finish,
    reset,
    keyExtractor: streamBlockKeyExtractor,
  };
}

export type ScrollableRef = {
  scrollToEnd?: (options?: { animated?: boolean }) => void;
};

/**
 * Smart auto-scroll hook for React Native `ScrollView` and `FlatList`.
 */
export function useNativeSmartScroll<T extends ScrollableRef>(
  dependency: unknown,
  options: { threshold?: number; animated?: boolean } = {},
) {
  const ref = useRef<T | null>(null);
  const controllerRef = useRef(createNativeSmartScrollController(options.threshold ?? 48));
  const [isPinned, setIsPinned] = useState(true);

  const onScroll = useCallback((event: NativeScrollEventLike) => {
    setIsPinned(controllerRef.current.onScroll(event));
  }, []);

  const scrollToEnd = useCallback(() => {
    controllerRef.current.pinToBottom();
    setIsPinned(true);
    ref.current?.scrollToEnd?.({ animated: options.animated ?? true });
  }, [options.animated]);

  useEffect(() => {
    if (!controllerRef.current.isPinned()) return;
    ref.current?.scrollToEnd?.({ animated: options.animated ?? false });
  }, [dependency, options.animated]);

  return { ref, isPinned, onScroll, scrollToEnd };
}
