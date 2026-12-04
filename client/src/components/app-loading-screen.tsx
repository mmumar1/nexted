export function AppLoadingScreen() {
  return (
    <div className="app-loading-screen" role="status" aria-live="polite">
      <div className="app-loading-content">
        <div className="app-loading-mark-frame">
          <img
            src="/learnpedia-symbol.png"
            alt=""
            className="app-loading-mark"
            width="242"
            height="228"
          />
        </div>
        <p className="app-loading-wordmark">Learnpedia</p>
        <span className="sr-only">Loading Learnpedia</span>
      </div>
    </div>
  );
}
