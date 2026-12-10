export function siteHeader(origin = '') {
  return `<a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="wrap site-header-inner">
        <a class="wordmark" href="${origin}/">
          <svg class="wordmark-icon" width="34" height="34" viewBox="0 0 48 48" fill="none" aria-hidden="true">
            <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="11.25" fill="#121C26" stroke="#243648" stroke-width="1.5"/>
            <rect class="logo-back" x="4.5" y="17" width="22" height="18" rx="3.5" fill="#3D6080"/>
            <g class="logo-front">
              <rect x="9.5" y="13" width="24" height="21" rx="4" fill="#D8FF69"/>
              <path d="M18.5 18.5L27.5 23.5L18.5 28.5V18.5Z" fill="#101820"/>
            </g>
            <rect class="logo-bar1" x="36.5" y="16.5" width="3.2" height="15" rx="1.6" fill="#D8FF69"/>
            <rect class="logo-bar2" x="41.5" y="20" width="2.6" height="8" rx="1.3" fill="#FF6B4A"/>
          </svg>
          <span class="wordmark-text">Slide<span>Video</span></span>
        </a>
        <input type="checkbox" id="nav-toggle-check" class="nav-toggle-input" aria-controls="site-nav" aria-label="Toggle navigation menu">
        <label for="nav-toggle-check" class="nav-toggle" aria-hidden="true">
          <span class="nav-toggle-bars"><span></span><span></span><span></span></span>
        </label>
        <nav id="site-nav" class="site-nav" aria-label="Main navigation">
          <a href="${origin}/#why-no-mic">Why no mic?</a>
          <a href="${origin}/#live-studio">Word sync</a>
          <a href="${origin}/#use-cases">Use cases</a>
          <a href="${origin}/examples.html">Examples</a>
          <a href="https://github.com/bitbeamer/slidevideo" target="_blank" rel="noopener">GitHub</a>
          <a class="nav-cta" href="${origin}/guide.html">Get started</a>
        </nav>
      </div>
    </header>`;
}

export function siteFooter(origin = '') {
  return `<footer class="site-footer">
    <div class="wrap footer-inner">
      <div class="footer-brand">
        <a class="wordmark" href="${origin}/"><img src="${origin}/assets/favicon.svg" width="28" height="28" alt=""><span class="wordmark-text">Slide<span>Video</span></span></a>
        <p>Narrated videos from slides, notes, and clips. Rendered on your machine.</p>
      </div>
      <nav aria-label="Footer">
        <a href="${origin}/examples.html">Examples</a>
        <a href="${origin}/guide.html">User manual</a>
        <a href="${origin}/changelog.html">Changelog</a>
        <a href="https://github.com/bitbeamer/slidevideo" target="_blank" rel="noopener">GitHub</a>
        <a href="${origin}/llms.txt">llms.txt</a>
        <a href="${origin}/privacy.html">Privacy notice</a>
        <a href="${origin}/impressum.html">Imprint</a>
      </nav>
    </div>
  </footer>`;
}
