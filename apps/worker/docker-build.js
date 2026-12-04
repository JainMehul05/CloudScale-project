function followBuild(modem, stream, onProgress) {
  return new Promise((resolve, reject) => {
    modem.followProgress(stream, (error, events) => {
      if (error) return reject(error);
      const failure = events.find(event => event.error || event.errorDetail?.message);
      if (failure) return reject(new Error(failure.errorDetail?.message || failure.error));
      resolve();
    }, onProgress);
  });
}

module.exports = { followBuild };
