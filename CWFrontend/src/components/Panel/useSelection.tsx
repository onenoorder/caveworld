import { useEffect, useState } from 'react';
import { InteractionService } from '_services/index';
import { SelectableEntity } from '_services/InteractionService';

// CAV-021 (architecture D5): the React↔sim bridge hook — one-way, read-only.
// Two seams, both read-only from the panel's perspective:
//
//   1. Selection events (instant swap): Select/Deselect notify listeners
//      synchronously, so the panel swaps with zero latency on the transition
//      the player just caused.
//   2. Data poll (live values): while a selection exists the hook re-derives
//      the selected entity reference at 100ms — count changes (build ticks,
//      dwarf steps) arrive at gameplay pace without 60 re-renders/sec. No
//      selection → no timer (the interval is started/stopped with the
//      selection, never leaked). If selectedEntity reads null on a poll
//      (service deselected by another path), the hook state follows — the
//      service is the single source of truth.
//
// View derivation stays pure in panelViews; this hook only owns the entity
// reference + the timer lifecycle. The service stays React-free (Core
// Architecture boundary): the panel never writes to services.

export const SELECTION_POLL_MS = 100;

export interface SelectionState {
  entity: SelectableEntity | null;
}

export function useSelection(): SelectionState {
  // Instance is absent only before World boot (GameComponent mounts the panel
  // only once booted, so this is a test/pre-boot defensive read).
  const [state, setState] = useState<SelectionState>({ entity: InteractionService.Instance ? InteractionService.Instance.selectedEntity : null });

  useEffect(() => {
    const service = InteractionService.Instance;

    // Pre-boot defensive path: no service yet → nothing to subscribe to. The
    // initial state above already reads null.
    if (!service)
      return;

    let poll: ReturnType<typeof setInterval> | null = null;
    const startPoll = () => {
      if (poll === null)
        poll = setInterval(() => {
          // The single source of truth decides; the hook follows to null too.
          setState({ entity: service.selectedEntity });
        }, SELECTION_POLL_MS);
    };
    const stopPoll = () => {
      if (poll !== null) {
        clearInterval(poll);
        poll = null;
      }
    };

    // A listener registered while a selection already exists still swaps
    // correctly: TryInteract re-fires Select on the next click, and the poll
    // below re-syncs the reference. Subscribe first so no event is missed.
    const unsubscribe = service.RegisterSelectionListener((entity) => {
      setState({ entity });
      // The poll runs only while a selection exists: counts change at
      // gameplay pace; a deselected panel has nothing to re-derive.
      if (entity === null)
        stopPoll();
      else
        startPoll();
    });

    // Initial sync — the mount may race a selection that happened between
    // render and effect; re-arm the poll for a pre-existing selection.
    setState({ entity: service.selectedEntity });
    if (service.selectedEntity !== null)
      startPoll();

    return () => {
      unsubscribe();
      stopPoll();
    };
  }, []);

  return state;
}
