import { defineConfig } from 'cypress';

export default defineConfig({
  e2e: {
    baseUrl: 'http://nginx:80',
    supportFile: 'cypress/support/e2e.ts',
    specPattern: 'cypress/e2e/**/*.cy.ts',
    video: false,
    // JUnit XML beside the screenshots (inside the mounted volume) — durable
    // per-failure messages for CI/headless runs whose terminal tails get
    // truncated.
    reporter: 'junit',
    reporterOptions: {
      mochaFile: 'cypress/screenshots/junit-results.xml',
      toConsole: false,
    },
        // The first visit boots the whole game: TextureService preloads every
    // dwarf animation frame (~350 PNGs served from nginx). Give the initial
    // page load room; per-assertion retries use the default command timeout.
    // CAV-038/039 validation (2027-01-01): on this VM the Dockerized Electron
    // boots with 45-60 s WebGL-stall frames, so the load event can take
    // longer than the previous 180 s window (CAV-039 evidence: real init
    // progress — "GPU stall due to ReadPixels" — while the 180 s load window
    // expired). 600 s absorbs the slow-boot straddle.
    pageLoadTimeout: 600000,
  },
});
