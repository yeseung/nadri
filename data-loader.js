(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MICROREGALO_NADRI_DATA_LOADER = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function resolveFetch(dependencies) {
    const fetchImpl = dependencies && dependencies.fetch ? dependencies.fetch : globalThis.fetch;
    if (typeof fetchImpl !== "function") throw new Error("fetch is unavailable");
    return fetchImpl;
  }

  function fetchPlainJson(url, dependencies) {
    const fetchImpl = resolveFetch(dependencies);
    return fetchImpl(url).then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    });
  }

  // Prefer the pre-compressed sibling when native stream decompression is
  // available, then fall back to the matching plain JSON artifact. Both are
  // emitted by the same collector run and therefore share a revision.
  function fetchJsonPreferGz(url, dependencies) {
    const fetchImpl = resolveFetch(dependencies);
    const DecompressionStreamImpl = dependencies && dependencies.DecompressionStream
      ? dependencies.DecompressionStream
      : globalThis.DecompressionStream;
    const ResponseImpl = dependencies && dependencies.Response ? dependencies.Response : globalThis.Response;

    if (typeof DecompressionStreamImpl !== "function" || typeof ResponseImpl !== "function") {
      return fetchPlainJson(url, dependencies);
    }

    return fetchImpl(`${url}.gz`)
      .then(response => {
        if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
        const decompressed = response.body.pipeThrough(new DecompressionStreamImpl("gzip"));
        return new ResponseImpl(decompressed).json();
      })
      .catch(() => fetchPlainJson(url, dependencies));
  }

  return { fetchPlainJson, fetchJsonPreferGz };
});
