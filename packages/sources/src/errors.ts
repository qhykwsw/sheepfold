import type { FetchErrorKind } from '@sheepfold/domain';

export class SourceFetchError extends Error {
  readonly kind: FetchErrorKind;
  readonly status: number | undefined;

  constructor(
    kind: FetchErrorKind,
    message: string,
    options?: { cause?: unknown; status?: number },
  ) {
    super(message, options);
    this.name = 'SourceFetchError';
    this.kind = kind;
    this.status = options?.status;
  }
}
