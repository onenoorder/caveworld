import { defineConfig } from 'cypress';

export default defineConfig({
  e2e: {
    baseUrl: 'http://nginx:80',
    supportFile: 'cypress/support/e2e.ts',
        specPattern: 'cypress/e2e/**/*.cy.ts',
    video: false,
    // The compose loop runs one Cypress process PER SPEC; with the default
    // trash-before-runs every process wiped cypress/screenshots at boot, so
    // all but the LAST spec's junit/screenshots were destroyed before the
    // volume was unmounted (CAV-034, 2026-12-31). Keep them: each spec
    // overwrites its own junit-${SPEC_NAME}.xml on every run.
    trashAssetsBeforeRuns: false,
    // JUnit XML beside the screenshots (inside the mounted volume) — durable
    // per-failure messages for CI/headless runs whose terminal tails get
    // truncated.
    reporter: 'junit',
        reporterOptions: {
      // Per-spec file when SPEC_NAME is set (the compose per-spec loop sets
      // it; a single `cypress run` without it keeps the shared default) —
      // otherwise every spec overwrites one file and all but the last
      // spec's evidence is lost.
      mochaFile: process.env.SPEC_NAME
        ? `cypress/screenshots/junit-${process.env.SPEC_NAME}.xml`
        : 'cypress/screenshots/junit-results.xml',
      toConsole: false,
    },
        // The first visit boots the whole game: TextureService preloads every
    // texture (1407 PNGs served from nginx) — under software GL on a loaded
    // desktop even the `load` event can exceed 3 minutes (CAV-034,
    // 2026-12-31: a 180 s budget timed out on a busy host). Give the
    // initial page load room; per-assertion retries use the default
    // command timeout.
    pageLoadTimeout: 300000,
  },
});
