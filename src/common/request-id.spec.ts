import { isValidRequestId, resolveRequestId } from './request-id';

describe('request id', () => {
  it.each(['a', 'abc-123_DEF.456', 'x'.repeat(128), '!~'])('accepts %s', (id) => {
    expect(isValidRequestId(id)).toBe(true);
    expect(resolveRequestId(id)).toBe(id);
  });

  it.each([
    '',
    'x'.repeat(129),
    'has space',
    'tab\tchar',
    'line\nbreak',
    'caf\u00e9',
    undefined,
    ['a', 'b'],
    42,
  ])('rejects %p and generates a UUID instead', (id) => {
    expect(isValidRequestId(id)).toBe(false);
    expect(resolveRequestId(id)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});
