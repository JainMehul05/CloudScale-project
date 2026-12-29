function followBuild(modem, stream, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => {
      stream.destroy();
      reject(new Error('Docker build or transfer timed out.'));
    };
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, { once: true });
    modem.followProgress(stream, (error, events) => {
      signal?.removeEventListener('abort', abort);
      if (error) return reject(error);
      const failure = events.find(event => event.error || event.errorDetail?.message);
      if (failure) return reject(new Error(failure.errorDetail?.message || failure.error));
      resolve();
    }, onProgress);
  });
}

module.exports = { followBuild };
