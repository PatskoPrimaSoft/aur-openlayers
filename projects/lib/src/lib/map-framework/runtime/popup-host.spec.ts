import { PopupHost } from './popup-host';

describe('PopupHost', () => {
  describe('keyboard and content', () => {
    let target: HTMLElement;
    let host: PopupHost;
    const buttons = () => Array.from(target.querySelectorAll<HTMLButtonElement>('[data-popup-close]'));

    beforeEach(() => {
      target = document.body.appendChild(document.createElement('div'));
      host = new PopupHost({ mount: target });
    });

    afterEach(() => {
      host.dispose();
      target.remove();
    });

    it('keeps focus and consumer content when a different item changes', () => {
      const input = document.createElement('input');
      input.value = 'draft';
      host.set([{ model: { id: 1 }, content: input, className: 'custom' }]);
      input.focus();
      const blur = jasmine.createSpy('blur');
      input.addEventListener('blur', blur);
      host.push([{ model: { id: 2 }, content: '<b>literal</b>' }]);
      expect(document.activeElement).toBe(input);
      expect(blur).not.toHaveBeenCalled();
      expect(target.querySelector('.custom input')).toBe(input);
      expect(input.value).toBe('draft');
      expect(target.querySelector('b')).toBeNull();
    });

    it('preserves the localized close name and focus by typed key across reordering', () => {
      host.set([{ model: { id: 1 }, content: 'first' }, { model: { id: '1' }, content: 'second' }]);
      const close = buttons()[0];
      expect(close.hasAttribute('aria-label')).toBeFalse();
      close.setAttribute('aria-label', 'Close first');
      close.focus();
      host.push([{ model: { id: '1' }, content: 'updated', priority: 2 }]);
      expect(document.activeElement).toBe(buttons()[1]);
      expect(buttons()[1].getAttribute('aria-label')).toBe('Close first');
      buttons()[1].click();
      expect(host.getItems().map(item => item.content)).toEqual(['updated']);
      expect(document.activeElement).toBe(buttons()[0]);
    });

    it('focuses the next close button and detaches old handlers on dispose', () => {
      host.set([1, 2, 3].map(id => ({ model: { id }, content: String(id) })));
      buttons()[0].focus();
      buttons()[0].click();
      expect(document.activeElement).toBe(buttons()[0]);
      const stale = buttons()[0];
      host.dispose();
      host.mount(target);
      host.push([{ model: { id: 2 }, content: 'new' }]);
      stale.click();
      expect(host.getItems().length).toBe(1);
    });

    it('returns focus to a focusable mount when the last keyed item closes', () => {
      target.tabIndex = -1;
      host.set([{ model: {}, content: 'message', dedupKey: 0 }]);
      buttons()[0].focus();
      buttons()[0].click();
      expect(document.activeElement).toBe(target);
    });

    it('does not redirect focus to the mount when cleared programmatically', () => {
      target.tabIndex = -1;
      host.set([{ model: { id: 1 }, content: 'message' }]);
      buttons()[0].focus();
      host.clear();
      expect(document.activeElement).not.toBe(target);
    });

    it('does not steal focus or collapse unkeyed messages with the same text', () => {
      target.tabIndex = -1;
      target.focus();
      const message = { model: {}, content: 'message' };
      host.set([message, message]);
      host.push([{ model: { id: 1 }, content: 'original' }]);
      host.push([{ model: { id: 1 }, content: 'updated' }]);
      expect(target.querySelectorAll('.mf-popup-item').length).toBe(3);
      expect(buttons().length).toBe(1);
      expect(target.textContent).toBe('messagemessageupdated×');
      expect(document.activeElement).toBe(target);
    });
  });

  it('does not accept items when disabled', () => {
    const target = document.createElement('div');
    const host = new PopupHost({ enabled: false });
    host.mount(target);
    host.push([{ model: { id: '1' }, content: 'a' }]);

    expect(host.getItems()).toEqual([]);
    expect(target.querySelector('.mf-popup-host')).toBeNull();
  });

  it('applies sort before maxItems limit', () => {
    const host = new PopupHost({
      maxItems: 2,
      sort: (a, b) => String(a.content).localeCompare(String(b.content)),
    });
    host.push([
      { model: { id: '1' }, content: 'b' },
      { model: { id: '2' }, content: 'a' },
      { model: { id: '3' }, content: 'c' },
    ]);

    expect(host.getItems().map((item) => item.content)).toEqual(['a', 'b']);
  });

  it('deduplicates items with last-win strategy', () => {
    const host = new PopupHost();
    host.push([
      { model: { id: '1' }, content: 'first', dedupKey: 'key-1', source: 'feature' },
      { model: { id: '1' }, content: 'second', dedupKey: 'key-1', source: 'cluster' },
    ]);

    expect(host.getItems()).toEqual([
      { model: { id: '1' }, content: 'second', dedupKey: 'key-1', source: 'cluster' },
    ]);
  });

  it('supports set vs push', () => {
    const host = new PopupHost();
    host.push([{ model: { id: '1' }, content: 'first' }]);
    host.set([{ model: { id: '2' }, content: 'second' }]);

    expect(host.getItems().map((item) => item.content)).toEqual(['second']);
  });

  it('mounts, renders, and remounts', () => {
    const targetA = document.createElement('div');
    const targetB = document.createElement('div');
    const host = new PopupHost();
    host.mount(targetA);
    host.push([{ model: { id: '1' }, content: 'first' }]);

    expect(targetA.querySelectorAll('.mf-popup-item').length).toBe(1);

    host.clear();
    expect(targetA.querySelectorAll('.mf-popup-item').length).toBe(0);

    host.dispose();
    expect(targetA.querySelector('.mf-popup-host')).toBeNull();

    host.mount(targetB);
    host.push([{ model: { id: '2' }, content: 'second' }]);
    expect(targetB.querySelectorAll('.mf-popup-item').length).toBe(1);
  });

  it('limits DOM and supports close/remove', () => {
    const target = document.createElement('div');
    const host = new PopupHost({ maxItems: 1 });
    host.mount(target);
    host.push([
      { model: { id: '1' }, content: 'first', dedupKey: '1' },
      { model: { id: '2' }, content: 'second', dedupKey: '2' },
    ]);

    expect(target.querySelectorAll('.mf-popup-item').length).toBe(1);

    const close = target.querySelector<HTMLButtonElement>('[data-popup-close]');
    expect(close).not.toBeNull();
    close?.click();

    expect(target.querySelectorAll('.mf-popup-item').length).toBe(0);
  });
});
