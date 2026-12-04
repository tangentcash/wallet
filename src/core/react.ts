import { DependencyList, useEffect, useRef, useState } from "react";

type EffectAsyncCallback = (...args: any[]) => Promise<any>;
type EffectDestructorCallback = () => void;

export class EffectAsyncRegistry {
  static tasks = new Set<EffectAsyncCallback>();
}

export function useEffectAsync(effectCallback: EffectAsyncCallback, deps?: DependencyList, destructorCallback?: EffectDestructorCallback) {
  return useEffect(() => {
    if (!EffectAsyncRegistry.tasks.has(effectCallback)) {
      EffectAsyncRegistry.tasks.add(effectCallback);
      effectCallback().then(() => EffectAsyncRegistry.tasks.delete(effectCallback));
    }
    return destructorCallback;
  }, deps);
}
export function useDebouncedEventTick(event: string, debounceMs: number = 1000, filter?: (event: any) => boolean): number {
  const [tick, setTick] = useState(0);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const bump = (raw: any) => {
      if (filterRef.current != null && !filterRef.current(raw))
        return;
      if (timeout != null)
        return;
      timeout = setTimeout(() => {
        timeout = null;
        setTick((v) => v + 1);
      }, debounceMs);
    };
    window.addEventListener(event, bump);
    return () => {
      window.removeEventListener(event, bump);
      if (timeout != null)
        clearTimeout(timeout);
    };
  }, [event, debounceMs]);
  return tick;
}