import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createStreamParser,
  type StreamBlock,
  type StreamParser,
  type StreamParserOptions,
  type StreamSnapshot,
} from "@streamkit/core";
import {
  createSmartScrollController,
  createThinkingController,
  splitSnapshotBlocks,
} from "./controllers.ts";

export type UseStreamMarkdownResult = {
  blocks: StreamBlock[];
  frozen: StreamBlock[];
  active: StreamBlock[];
  frozenCount: number;
  raw: string;
  isComplete: boolean;
  push: (chunk: string) => StreamSnapshot;
  finish: () => StreamSnapshot;
  reset: () => void;
};

/**
 * React hook wrapping `@streamkit/core`'s incremental block-freezing parser.
 * Works with both imperative `push()`/`finish()` calls and optional `AsyncIterable<string>` sources.
 */
export function useStreamMarkdown(
  source?: AsyncIterable<string> | null,
  options: StreamParserOptions = {},
): UseStreamMarkdownResult {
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

  const { frozen, active } = useMemo(() => splitSnapshotBlocks(snapshot), [snapshot]);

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
  };
}

export type UseSmartScrollOptions = {
  threshold?: number;
  behavior?: ScrollBehavior;
};

/**
 * Smart auto-scroll hook that follows streaming tokens only while pinned to the bottom.
 * Scrolling up immediately yields control to the user until they return to the bottom.
 */
export function useSmartScroll<T extends HTMLElement>(
  dependency: unknown,
  options: UseSmartScrollOptions = {},
) {
  const ref = useRef<T | null>(null);
  const controllerRef = useRef(createSmartScrollController(options.threshold ?? 48));
  const [isPinned, setIsPinned] = useState(true);

  const onScroll = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const pinned = controllerRef.current.onScroll({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
    setIsPinned(pinned);
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = ref.current;
    controllerRef.current.pinToBottom();
    setIsPinned(true);
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: options.behavior ?? "auto" });
    }
  }, [options.behavior]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !controllerRef.current.isPinned()) return;
    el.scrollTo({ top: el.scrollHeight, behavior: options.behavior ?? "auto" });
  }, [dependency, options.behavior]);

  return { ref, isPinned, onScroll, scrollToBottom };
}

/**
 * Clipboard copy hook with automatic `copied` reset timer for code blocks.
 */
export function useCopyCode(resetDelayMs = 1500) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const copy = useCallback(
    async (text: string): Promise<boolean> => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), resetDelayMs);
        return true;
      } catch {
        return false;
      }
    },
    [resetDelayMs],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return { copied, copy };
}

/**
 * Collapsible `<think>` reasoning block hook with elapsed duration tracking.
 */
export function useThinkingBlock(isComplete: boolean, defaultOpen = false) {
  const controllerRef = useRef(createThinkingController(defaultOpen));
  const [state, setState] = useState(() => controllerRef.current.getState());

  useEffect(() => {
    if (!isComplete) {
      setState(controllerRef.current.start());
    } else {
      setState(controllerRef.current.stop());
    }
  }, [isComplete]);

  const toggle = useCallback(() => {
    setState(controllerRef.current.toggle());
  }, []);

  const setOpen = useCallback((open: boolean) => {
    setState(controllerRef.current.setOpen(open));
  }, []);

  return {
    isOpen: state.isOpen,
    isThinking: state.isThinking,
    elapsedMs: state.elapsedMs,
    toggle,
    setOpen,
  };
}
