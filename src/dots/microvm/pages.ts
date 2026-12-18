import { MicroVMError } from "./errors.js";

/** Reads a list one page at a time with `nextItems()`, or all of it with `for await`. */
export class Pages<T> implements AsyncIterable<T> {
  private token: string | undefined;
  private started = false;

  /** @internal */
  constructor(
    private readonly fetchPage: (
      token: string | undefined
    ) => Promise<{ items: T[]; next?: string | null }>,
    nextToken?: string
  ) {
    this.token = nextToken || undefined;
  }

  /** True until a page came back without a next-page token. */
  get hasNext(): boolean {
    return !this.started || this.token !== undefined;
  }

  /** The token that resumes after the last page read, if there is one. */
  get nextToken(): string | undefined {
    return this.token;
  }

  async nextItems(): Promise<T[]> {
    if (!this.hasNext) throw new MicroVMError("no more items to list", {
      code: "INVALID_ARGUMENT",
    });
    const page = await this.fetchPage(this.token);
    this.started = true;
    this.token = page.next || undefined;
    return page.items;
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<T> {
    while (this.hasNext) yield* await this.nextItems();
  }
}

/**
 * Offsets the next page token for the MicroVM API, which pages with
 * `page`/`per_page`. `total` is exact when the API returns it; otherwise a
 * short page ends the list.
 */
export function nextPageToken(
  total: number | null | undefined,
  page: number,
  perPage: number | undefined,
  count: number
): string | undefined {
  if (count === 0) return undefined;
  if (total !== undefined && total !== null) {
    const size = perPage ?? count;
    return page * size < total ? String(page + 1) : undefined;
  }
  if (perPage === undefined) return undefined;
  return count >= perPage ? String(page + 1) : undefined;
}
