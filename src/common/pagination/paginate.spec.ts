import { paginate } from './paginate';

describe('paginate', () => {
  it('computes the window and meta', async () => {
    const fetchPage = jest.fn().mockResolvedValue(['a', 'b']);
    const result = await paginate({ page: 3, limit: 10 }, fetchPage, () => Promise.resolve(45));
    expect(fetchPage).toHaveBeenCalledWith({ skip: 20, take: 10 });
    expect(result).toEqual({
      data: ['a', 'b'],
      meta: { total: 45, page: 3, limit: 10, totalPages: 5 },
    });
  });

  it('clamps the limit to 100', async () => {
    const fetchPage = jest.fn().mockResolvedValue([]);
    const result = await paginate({ page: 1, limit: 500 }, fetchPage, () => Promise.resolve(250));
    expect(fetchPage).toHaveBeenCalledWith({ skip: 0, take: 100 });
    expect(result.meta).toEqual({ total: 250, page: 1, limit: 100, totalPages: 3 });
  });

  it('reports zero pages for an empty set', async () => {
    const result = await paginate(
      { page: 1, limit: 20 },
      () => Promise.resolve([]),
      () => Promise.resolve(0),
    );
    expect(result.meta.totalPages).toBe(0);
  });
});
