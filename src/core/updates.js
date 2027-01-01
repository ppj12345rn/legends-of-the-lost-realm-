const WAIT = 2500;

/**
 * Browsers may keep an old copy of the page for a while after a release.
 * Opens the new release if there is one, and answers true while the page is being replaced.
 */
export async function openNewestRelease() {
  if (!__CHECK_UPDATES__) return false;
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(WAIT) });
    const { build } = await response.json();
    const address = new URL(location.href);
    // Tried once already, so play what we have instead of reloading forever.
    if (!build || build === __BUILD_ID__ || address.searchParams.get('build') === build) return false;
    address.searchParams.set('build', build);
    location.replace(address);
    return true;
  } catch {
    // Offline or slow: the copy we have still works.
    return false;
  }
}
