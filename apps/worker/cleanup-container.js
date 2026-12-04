async function removeExpiredContainer(container, deployment, testRun) {
  try {
    const info = await container.inspect();
    const labels = info.Config.Labels || {};
    if (labels['cloudscale.deploymentId'] !== deployment.id ||
        labels['cloudscale.projectId'] !== deployment.projectId ||
        (testRun && labels['cloudscale.testRun'] !== testRun)) {
      throw new Error('Container ownership could not be verified');
    }
    await container.remove({ force: true });
  } catch (error) {
    if (error.statusCode !== 404) throw error;
  }
}

module.exports = { removeExpiredContainer };
