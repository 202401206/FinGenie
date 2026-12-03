/** One allowance deadline for the authenticated account, across workspace views. */
export function createAiCooldown() {
  let retryAt = 0;
  const listeners = new Set();
  function publish(deadline) {
    retryAt = deadline;
    for (const listener of listeners) listener();
  }
  return {
    getSnapshot: () => retryAt,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    extend(deadline) {
      if (deadline > retryAt) publish(deadline);
    },
    expire() {
      if (retryAt && retryAt <= Date.now()) publish(0);
    },
  };
}
