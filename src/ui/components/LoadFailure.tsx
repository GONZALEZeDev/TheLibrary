/**
 * What a page shows in place of its content when it could not be loaded: what went wrong, and a
 * button to try again.
 *
 * @packageDocumentation
 */
import { RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './Button';

/** Props of {@link LoadFailure}. */
export interface LoadFailureProps {
  /** The query that failed (a TanStack Query result): the button runs it again. */
  readonly query: { readonly isFetching: boolean; readonly refetch: () => Promise<unknown> };
  /** The label of the button, already translated. */
  readonly retryLabel: string;
  /** What went wrong: a `StatusLine`. */
  readonly children: ReactNode;
}

/**
 * The failure of a page.
 *
 * @returns The line, then the button, which turns and waits while the query runs again.
 */
export function LoadFailure({ query, retryLabel, children }: LoadFailureProps) {
  return (
    <>
      {children}
      <div className="mt-3">
        <Button
          look="subtle"
          icon={RotateCw}
          spinning={query.isFetching}
          disabled={query.isFetching}
          onClick={() => {
            void query.refetch();
          }}
        >
          {retryLabel}
        </Button>
      </div>
    </>
  );
}
