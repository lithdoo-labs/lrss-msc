// Allow focused host tests to use a sealed local candidate without replacing dist.
export const installationPath = process.env.BB_INSTALLATION_BUNDLE ??
  new URL('../dist/installation-bundle.json',import.meta.url);
