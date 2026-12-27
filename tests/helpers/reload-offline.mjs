export async function closeTestServer(server) {
  if (!server.listening) return;
  await new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  });
}

// A service worker can still reach the origin while the page is offline.
// Shut down this test's HTTP server before the worker probes for a new release.
export async function reloadOffline(page, server) {
  await page.context().setOffline(true);
  await closeTestServer(server);
  await page.reload();
}
