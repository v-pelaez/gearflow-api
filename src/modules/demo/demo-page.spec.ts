import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const demoDir = join(__dirname, '..', '..', '..', 'public', 'demo');
const script = readFileSync(join(demoDir, 'app.js'), 'utf8');
const html = readFileSync(join(demoDir, 'index.html'), 'utf8');

type Listener = () => void;

// Just enough of an element for app.js to start up and handle a click.
function fakeElement() {
  const listeners: Listener[] = [];
  return {
    addEventListener: (_type: string, listener: Listener) => listeners.push(listener),
    click: () => listeners.forEach((listener) => listener()),
    append: () => undefined,
    replaceChildren: () => undefined,
    insertAdjacentHTML: () => undefined,
    setAttribute: () => undefined,
    classList: { add: () => undefined },
  };
}

// Runs the real browser script against a fake page. Requests never settle: only their start matters.
function loadPage(umami?: { track: (name: string) => unknown }) {
  const fire = fakeElement();
  const docsLinks = [fakeElement(), fakeElement()];
  const requests: string[] = [];
  runInNewContext(script, {
    window: { umami },
    document: {
      getElementById: (id: string) => (id === 'fire' ? fire : fakeElement()),
      querySelectorAll: (selector: string) => (selector === 'a[href="/api/docs"]' ? docsLinks : []),
      createElement: fakeElement,
    },
    fetch: (url: string) => {
      requests.push(url);
      return new Promise(() => undefined);
    },
    performance,
    setTimeout,
  });
  return { fire, docsLinks, requests };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('Demo page analytics', () => {
  it('has the API docs link the script listens to', () => {
    expect(html).toContain('href="/api/docs"');
  });

  it('sends one event per Fire press, with nothing but its name', () => {
    const track = vi.fn();
    const { fire } = loadPage({ track });
    expect(track).not.toHaveBeenCalled();
    fire.click();
    fire.click();
    expect(track.mock.calls).toEqual([['demo-fire'], ['demo-fire']]);
  });

  it('sends an event from every API docs link', () => {
    const track = vi.fn();
    const { docsLinks } = loadPage({ track });
    docsLinks.forEach((link) => link.click());
    expect(track.mock.calls).toEqual([['api-docs-click'], ['api-docs-click']]);
  });

  it.each([
    { name: 'is missing', umami: undefined },
    {
      name: 'throws',
      umami: {
        track: () => {
          throw new Error('blocked');
        },
      },
    },
    // An unhandled rejection would fail the test run.
    { name: 'rejects', umami: { track: () => Promise.reject(new Error('offline')) } },
    { name: 'never answers', umami: { track: () => new Promise(() => undefined) } },
  ])('keeps the button and link working when Umami $name', async ({ umami }) => {
    const { fire, docsLinks, requests } = loadPage(umami);
    expect(() => docsLinks[0]?.click()).not.toThrow();
    expect(() => fire.click()).not.toThrow();
    await settle();
    expect(requests).toContain('/api/v1/rentals');
  });
});
