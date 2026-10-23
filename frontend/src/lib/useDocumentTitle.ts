import { useEffect } from 'react';

/**
 * Hook to set document title dynamically for accessibility and tab management.
 * (Section M: Accessibility & Section B: Pages and navigation)
 */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    const prev = document.title;
    document.title = `${title} | AMS Kolhapur`;
    return () => {
      document.title = prev;
    };
  }, [title]);
}
