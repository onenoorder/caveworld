#!/bin/sh
# CAV-034 (2027-01-01): run the five operational-toggle spec files, one fresh
# Cypress/Electron process per spec — the per-test split of the former single
# operational-toggle.cy.ts monolith (see operational-toggle-helpers.ts for the
# run-long session-degradation analysis that motivated the split).
#
# Lives as a FILE so the compose `run` invocation (`sh ./scripts/...`) never
# carries shell substitution through the Windows host command line — inline
# `$var` strings get emptied by the host shell layer before the container sees
# them (observed 04:00: the loop silently ran zero specs and exited 0).
#
# Mirrors the docker-compose-test.yml loop semantics: SPEC_NAME gives each
# spec its own junit file, continue past a failing spec, exit nonzero iff at
# least one spec failed.
fail=0
for f in \
  cypress/e2e/operational-toggle-e1.cy.ts \
  cypress/e2e/operational-toggle-e23.cy.ts \
  cypress/e2e/operational-toggle-e4.cy.ts \
  cypress/e2e/operational-toggle-e5.cy.ts \
  cypress/e2e/operational-toggle-e7.cy.ts
do
  name=$(basename "$f" .cy.ts)
  echo "=== CAV-034 spec: $name ==="
  SPEC_NAME="$name" cypress run --spec "$f" || fail=1
done
exit "$fail"
