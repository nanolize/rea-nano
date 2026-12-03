/** `size` file bytes starting at file `offset`, loaded at virtual `address`. */
export interface FileMapping {
  readonly address: bigint;
  readonly offset: number;
  readonly size: number;
}

/** Virtual memory the loader zero-fills; no file bytes back it. */
export interface ZeroFillMapping {
  readonly address: bigint;
  readonly size: bigint;
}
