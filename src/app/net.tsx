import { Component, type ReactNode, useEffect } from 'react';
import { closeNote, closeSheet, go, openNote, type Page, say, setUnsaved } from './ui.ts';

interface Props {
  /** What stands there instead. `again` tries once more. */
  instead: (again: () => void) => ReactNode;
  children: ReactNode;
}

/** When something in the app itself breaks, only that part goes and not the whole page. What was saved is on the disk by then. */
export class Net extends Component<Props, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError(): { broken: boolean } { return { broken: true }; }
  override render(): ReactNode {
    return this.state.broken ? this.props.instead(() => this.setState({ broken: false })) : this.props.children;
  }
}

/** In place of a sheet: it goes, and the page below it is there as before. */
export function BrokenSheet({ which, place }: { which: 'sheet' | 'note'; place?: string }) {
  useEffect(() => {
    // Nobody wants to go back to it.
    setUnsaved(which, '');
    (which === 'note' ? closeNote : closeSheet)();
    say('این پنجره خراب شد و بسته شد؛ هر چه ثبت شده بود سرِ جایش است', { warn: true, ...(which === 'sheet' ? { way: 'بنویس چه شد', undo: () => openNote(place ? { place } : {}) } : {}) });
  }, []);
  return null;
}

export const BrokenPage = ({ page, again }: { page: Page; again: () => void }) => (
  <div className="page narrow">
    <div className="empty">
      <p>این صفحه باز نشد. هر چه ثبت کرده‌ای سرِ جایش است.</p>
      <button type="button" className="main" onClick={again}>دوباره امتحان کن</button>
      <button type="button" className="plain" onClick={() => openNote({ place: page })}>بنویس چه شد</button>
      {page !== 'home' && <button type="button" className="link" onClick={() => go('home')}>برو به خانه</button>}
    </div>
  </div>
);

export const BrokenApp = () => (
  <main className="gate">
    <h1>برنامه گیر کرد</h1>
    <p>هر چه ثبت کرده‌ای سرِ جایش است. یک بار از نو بازش کن.</p>
    <button type="button" className="main wide" onClick={() => location.reload()}>از نو باز کن</button>
  </main>
);
