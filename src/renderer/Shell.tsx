/**
 * The empty Focus-deck frame U1a ships so `npm start` opens a real window. U6 replaces it with the
 * App (setup screen, feed, status line, settings).
 */
export function Shell() {
  return (
    <div className="deck">
      <header className="top">
        <span className="logo">Pi</span>
        <div className="segs" aria-hidden="true">
          <i className="wait" />
        </div>
      </header>
      <main className="card">
        <p className="meta">Waiting for Claude Code</p>
        <h3>Cards appear here while Claude Code works.</h3>
      </main>
      <footer className="foot">
        <span>Earlier cards (0)</span>
      </footer>
    </div>
  );
}
