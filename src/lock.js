let current = null;
let queue = Promise.resolve();

export function jobStatus() {
  return current
    ? { busy: true, name: current.name, startedAt: current.startedAt }
    : { busy: false, name: null, startedAt: null };
}

export function runExclusive(name, fn) {
  const job = queue.then(async () => {
    if (current) {
      throw new Error(`Busy: ${current.name} since ${current.startedAt}`);
    }
    current = { name, startedAt: new Date().toISOString() };
    try {
      return await fn();
    } finally {
      current = null;
    }
  });
  queue = job.then(
    () => undefined,
    () => undefined,
  );
  return job;
}
