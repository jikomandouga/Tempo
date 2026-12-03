/**
 * Last line of defence: if rendering crashes, show a calm recovery screen instead of a blank
 * page. Data lives in IndexedDB and is untouched; the user can save a backup, then reload.
 */
import { Component, type ReactNode } from 'react';
import { downloadBackup } from '../features/data/dataActions';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; saved: string | null }> {
  state = { error: null as Error | null, saved: null as string | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Tempo crashed', error);
  }

  render() {
    const { error, saved } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="crash" role="alert">
        <h1>表示中に問題が起きました</h1>
        <p>データはこの端末に保存されたままです。念のためバックアップを保存してから、再読み込みしてください。</p>
        <div className="crash__actions">
          <button
            className="btn"
            onClick={() =>
              void downloadBackup()
                .then((m) => this.setState({ saved: m }))
                .catch(() => this.setState({ saved: 'バックアップを保存できませんでした' }))
            }
          >
            バックアップを保存
          </button>
          <button className="btn btn--primary" onClick={() => location.reload()}>
            再読み込み
          </button>
        </div>
        {saved && <p className="small muted">{saved}</p>}
        <details className="small muted">
          <summary>詳細</summary>
          <pre>{String(error.stack ?? error.message)}</pre>
        </details>
      </main>
    );
  }
}
