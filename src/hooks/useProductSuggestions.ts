import { useEffect, useRef, useState } from "react";

const MIN_CHARS = 3;
const DEBOUNCE_MS = 600;

/**
 * Search-as-you-type for the manual form's Name and Brand boxes. Waits for a
 * short pause (each search is an AI call) and ignores answers to anything
 * but the latest text. Pass null to stop searching and clear the list.
 */
export function useProductSuggestions<T>(query: string | null, search: (q: string) => Promise<T[]>) {
  const [state, setState] = useState<{ status: "idle" | "loading" | "done" | "failed"; results: T[] }>({
    status: "idle",
    results: [],
  });
  const requestId = useRef(0);
  const searchRef = useRef(search);
  searchRef.current = search;

  useEffect(() => {
    const id = ++requestId.current;
    const q = query?.trim() ?? "";
    if (q.length < MIN_CHARS) {
      setState({ status: "idle", results: [] });
      return;
    }
    const timer = setTimeout(() => {
      setState((s) => ({ status: "loading", results: s.results }));
      searchRef.current(q).then(
        (results) => {
          if (id === requestId.current) setState({ status: "done", results });
        },
        () => {
          if (id === requestId.current) setState({ status: "failed", results: [] });
        },
      );
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  return state;
}
