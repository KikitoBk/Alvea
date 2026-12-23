import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * What cannot be drawn says so, and leaves the rest of the app standing: one
 * can go elsewhere, or open it again. Without this, a single error empties the
 * page. Everything written is in the database: nothing is lost here. `shows`
 * says what is drawn: once it changes, it is tried again.
 */
export class Crash extends Component<{ shows?: string; children: ReactNode }, { failed: boolean; shows?: string }> {
  override state: { failed: boolean; shows?: string } = { failed: false, shows: this.props.shows };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps({ shows }: { shows?: string }, state: { shows?: string }) {
    return shows === state.shows ? null : { failed: false, shows };
  }
  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Could not be drawn', error, info.componentStack);
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="grid h-full min-h-60 place-items-center p-6 text-center">
        <div className="glass max-w-[44ch] rounded-[22px] p-6">
          <p className="font-display text-[24px] font-bold">Ça n’a pas pu s’afficher</p>
          <p className="mt-1.5 text-ink-muted">Ce que tu as écrit est gardé. Recharge la page, ou va ailleurs dans Alvéa.</p>
          <button type="button" onClick={() => window.location.reload()} className="btn-amber mt-4 inline-flex h-10 items-center rounded-2xl px-4 font-semibold">
            Recharger
          </button>
        </div>
      </div>
    );
  }
}
