function LearnpediaSymbol() {
  return (
    <svg
      className="app-loading-mark"
      viewBox="0 0 242 230"
      role="img"
      aria-label="Learnpedia"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="learnpedia-navy" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#20569B" />
          <stop offset="1" stopColor="#092849" />
        </linearGradient>
        <linearGradient id="learnpedia-teal" x1="0" y1="0" x2="0.9" y2="1">
          <stop stopColor="#13C6BE" />
          <stop offset="1" stopColor="#008F9B" />
        </linearGradient>
        <linearGradient id="learnpedia-orange" x1="0.1" y1="0" x2="0.9" y2="1">
          <stop stopColor="#FFB000" />
          <stop offset="0.72" stopColor="#FF7900" />
          <stop offset="1" stopColor="#E84F16" />
        </linearGradient>
        <linearGradient id="learnpedia-fold" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#A93211" />
          <stop offset="1" stopColor="#F36A13" />
        </linearGradient>
      </defs>
      <path
        fill="url(#learnpedia-navy)"
        d="M22 42 51 49c17 4 27 17 27 34v145l-56-20C10 203 4 193 4 179V60c0-13 7-21 18-18Z"
      />
      <path
        fill="url(#learnpedia-teal)"
        d="M98 4 184 40c14 6 22 17 22 32v45c0 15-7 26-21 34l-95 54V13c0-9 3-12 8-9Z"
      />
      <path
        fill="url(#learnpedia-orange)"
        d="m88 181 12-18c4-6 10-11 18-15l95-51c8-4 14-9 19-15 4-5 8-4 12 1 3 4 4 9 4 16v57c0 15-8 26-22 32l-111 47c-14 6-25 1-30-10-5-12-3-29 3-44Z"
      />
      <path
        fill="url(#learnpedia-fold)"
        d="m79 211 21-48c-9 11-15 23-19 35-3 9-4 17-2 23 5 11 16 16 30 10l10-4c-20 1-34-4-40-16Z"
      />
    </svg>
  );
}

export function AppLoadingScreen() {
  return (
    <div className="app-loading-screen" role="status" aria-live="polite">
      <div className="app-loading-content">
        <LearnpediaSymbol />
        <p className="app-loading-wordmark">Learnpedia</p>
        <span className="sr-only">Loading Learnpedia</span>
      </div>
    </div>
  );
}
