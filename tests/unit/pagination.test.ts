import { describe, expect, it } from 'vitest';

import {
  pageMeta,
  paginationSchema,
  toSkip,
} from '../../src/shared/http/pagination';

describe('pagination', () => {
  it('calculates page metadata', () => {
    expect(pageMeta(45, 2, 20)).toEqual({
      page: 2,
      pageSize: 20,
      total: 45,
      totalPages: 3,
    });
  });

  it('applies default page and pageSize', () => {
    expect(paginationSchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it('coerces query string values', () => {
    expect(paginationSchema.parse({ page: '3', pageSize: '50' })).toEqual({
      page: 3,
      pageSize: 50,
    });
  });

  it('rejects invalid pagination values', () => {
    expect(() => paginationSchema.parse({ page: '0' })).toThrow();
    expect(() => paginationSchema.parse({ pageSize: '101' })).toThrow();
    expect(() => paginationSchema.parse({ page: 'abc' })).toThrow();
  });

  it('calculates the database skip offset', () => {
    expect(toSkip(1, 20)).toBe(0);
    expect(toSkip(3, 20)).toBe(40);
  });
});
