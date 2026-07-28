(function () {
  const FE = window.MICROREGALO_NADRI_FILTER_ENGINE;
  const dataLoader = window.MICROREGALO_NADRI_DATA_LOADER;
  const presentation = window.MICROREGALO_NADRI_EVENT_PRESENTATION;
  const detailControllerModule = window.MICROREGALO_NADRI_DETAIL_CONTROLLER;
  const filterControllerModule = window.MICROREGALO_NADRI_FILTER_CONTROLLER;
  const listControllerModule = window.MICROREGALO_NADRI_LIST_CONTROLLER;
  const mapControllerModule = window.MICROREGALO_NADRI_MAP_CONTROLLER;

  // 강남역 (Gangnam Station) — the honest, disclosed fallback base point for
  // distance filtering whenever geolocation isn't available/granted. Never
  // silently presented as the user's real location — see getBasePoint()/the
  // *-base-caption UI. The map itself starts with the nationwide overview
  // configured below.
  const GANGNAM_STATION = { lat: 37.4979, lng: 127.0276 };

  const config = {
    // Keep corrected source links from being masked by a previously cached
    // events snapshot after this release.
    dataUrl: "data/events.json?v=20260725-culture-portal-links",
    detailsUrl: "data/event-details.json",
    // Used to flag old source snapshots in the data-information screen.
    staleThresholdMs: 48 * 60 * 60 * 1000,
    // A nationwide overview must include Jeju as well as the mainland.
    fallbackCenter: [35.8, 127.8],
    fallbackZoom: 6,
    geolocationTimeoutMs: 10000,
    pageSize: 30,
    baseViewportRadiusM: 10000,
    myLocationViewportRadiusM: 5000,
    // Nearby locations are grouped in screen pixels, not degrees, so the
    // count badge represents only truly overlapping locations. Individual
    // events always retain the full teardrop pin, even on a wide map view.
    mapClusterRadiusPx: 5,
    mapClusterZoomThreshold: 10,
    mapClusterClickZoomStep: 1
  };

  if (typeof document === "undefined") return;
  if (!presentation || !detailControllerModule || !filterControllerModule || !listControllerModule || !mapControllerModule) {
    throw new Error("nadri UI controller modules are required");
  }

  const {
    formatDistance,
    formatItemPlace,
    formatItemPeriod,
    isHttpUrl,
    buildEventMetaSummary
  } = presentation;

  const i18n = window.MICROREGALO_NADRI_I18N;
  const storageKey = "microregalo_nadri_locale";
  const legacyStorageKey = "microregalo_kidsfree_locale";

  const state = {
    locale: getInitialLocale(),
    data: null,
    loadError: false,
    items: [], // state.data.items normalized via FE.normalizeItemFacets
    itemsById: new Map(),
    userLocation: null,
    geolocationRequested: false, // avoid re-prompting every distance-chip tap after a denial
    distanceById: null, // Map(id -> km from the active base point), recomputed per userLocation/dataset change
    // UI controllers own their own ephemeral state. The app state remains
    // limited to dataset, locale, and geographic base-point concerns.
  };

  const elements = {
    languageSelect: document.getElementById("language-select"),
    pageDisclaimer: document.getElementById("page-disclaimer"),
    dataInfoButton: document.getElementById("data-info-button"),
    dataInfoCloseButton: document.getElementById("data-info-close-button"),
    enrichmentNote: document.getElementById("enrichment-note"),
    tabButtons: {
      list: document.getElementById("tab-list-button"),
      map: document.getElementById("tab-map-button"),
      info: document.getElementById("tab-info-button")
    },
    tabPanels: {
      list: document.getElementById("list-view"),
      map: document.getElementById("map-view"),
      info: document.getElementById("info-view")
    },
    filterBar: document.getElementById("filter-bar"),
    regionChipGroup: document.getElementById("region-chip-group"),
    dateStartInput: document.getElementById("date-start-input"),
    dateEndInput: document.getElementById("date-end-input"),
    dateNextWeekButton: document.getElementById("date-next-week-button"),
    dateClearButton: document.getElementById("date-clear-button"),
    searchInput: document.getElementById("search-input"),
    sortSelect: document.getElementById("sort-select"),
    sortOptionDistance: document.getElementById("sort-option-distance"),
    locateStatus: document.getElementById("locate-status"),
    thisMonthGroup: document.getElementById("this-month-group"),
    thisMonthList: document.getElementById("this-month-list"),
    nextMonthGroup: document.getElementById("next-month-group"),
    nextMonthList: document.getElementById("next-month-list"),
    loadingMessage: document.getElementById("loading-message"),
    emptyMessage: document.getElementById("empty-message"),
    loadErrorMessage: document.getElementById("load-error-message"),
    listPagination: document.getElementById("list-pagination"),
    listPagePrev: document.getElementById("list-page-prev"),
    listPageNext: document.getElementById("list-page-next"),
    listPageIndicator: document.getElementById("list-page-indicator"),
    mapContainer: document.getElementById("map"),
    mapBaseCaption: document.getElementById("map-base-caption"),
    mapViewportCaption: document.getElementById("map-viewport-caption"),
    distanceBaseCaption: document.getElementById("distance-base-caption"),
    dataInfoIntro: document.getElementById("data-info-intro"),
    dataInfoSources: document.getElementById("data-info-sources"),
    dataInfoFilters: document.getElementById("data-info-filters"),
    dataInfoGenerated: document.getElementById("data-info-generated"),
    dataInfoWindow: document.getElementById("data-info-window"),
    dataInfoTotal: document.getElementById("data-info-total"),
    detailModal: document.getElementById("detail-modal"),
    detailCloseButton: document.getElementById("detail-close-button"),
    detailBody: document.getElementById("detail-body"),
    mobileFilterBackdrop: document.getElementById("mobile-filter-backdrop"),
    mobileClearAllHandle: document.getElementById("handle-clear-all"),
    mobileListHandle: document.getElementById("handle-list"),
    mobileMyLocationHandle: document.getElementById("handle-distance")
  };

  const detailController = detailControllerModule.createDetailController({
    document,
    window,
    history,
    location,
    navigator,
    elements: { modal: elements.detailModal, closeButton: elements.detailCloseButton, body: elements.detailBody },
    dataLoader,
    detailsUrl: config.detailsUrl,
    presentation,
    getText: t,
    getDataMeta: () => state.data && state.data.meta,
    getItemById: id => state.itemsById.get(id),
    getSources: () => (state.data && state.data.meta && state.data.meta.sources) || []
  });

  const filterController = filterControllerModule.createFilterController({
    document,
    window,
    elements,
    FE,
    getText: t,
    getItems: () => state.items,
    getData: () => state.data,
    onFiltersChanged: reason => {
      listController.resetPage();
      listController.render();
      if (reason !== "sort") mapController.renderMarkers();
    },
    onRequestDistanceLocation: requestGeolocationForDistanceFilter,
    onShowMap: showDefaultMap,
    isMapActive: () => elements.tabButtons.map.classList.contains("is-active"),
    onShowList: () => activateTab("list"),
    onGoToCurrentLocation: goToCurrentLocation
  });

  const listController = listControllerModule.createListController({
    document,
    elements,
    FE,
    pageSize: config.pageSize,
    getText: t,
    getData: () => state.data,
    getLoadError: () => state.loadError,
    getFilteredItems,
    sortItems,
    getUserLocation: () => state.userLocation,
    getDistanceById: () => state.distanceById,
    presentation,
    onOpenDetail: item => detailController.open(item)
  });

  const mapController = mapControllerModule.createMapController({
    L,
    FE,
    config,
    elements,
    getText: t,
    getFilteredItems,
    getUserLocation: () => state.userLocation,
    getDistanceById: () => state.distanceById,
    getBasePoint,
    formatDistance,
    formatItemPlace,
    formatItemPeriod,
    buildEventMetaSummary,
    onOpenDetail: item => detailController.open(item)
  });

  function normalizeLocale(locale) {
    const normalized = (locale || "").toLowerCase();
    if (["zh-tw", "zh-hk", "zh-mo", "zh-hant"].includes(normalized)) return "zht";
    return normalized.slice(0, 2);
  }

  function getInitialLocale() {
    let saved = localStorage.getItem(storageKey);
    // One-time migration: fall back to the legacy "kidsfree" locale key if
    // the new key hasn't been written yet, and carry the value forward.
    if (!saved) {
      const legacySaved = localStorage.getItem(legacyStorageKey);
      if (legacySaved) {
        saved = legacySaved;
        localStorage.setItem(storageKey, saved);
      }
    }
    if (saved && window.MICROREGALO_NADRI_I18N && window.MICROREGALO_NADRI_I18N.locales[saved]) return saved;

    const browserLocales = navigator.languages && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ""];
    const i18nRef = window.MICROREGALO_NADRI_I18N;
    return browserLocales.map(normalizeLocale).find(locale => i18nRef && i18nRef.locales[locale]) || (i18nRef ? i18nRef.defaultLocale : "en");
  }

  function t() {
    return i18n.locales[state.locale] || i18n.locales[i18n.defaultLocale];
  }

  function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  }

  function clearChildren(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function renderLanguageOptions() {
    elements.languageSelect.innerHTML = "";
    i18n.supportedLocales.forEach(locale => {
      const option = document.createElement("option");
      option.value = locale;
      option.textContent = i18n.labels[locale];
      option.selected = locale === state.locale;
      elements.languageSelect.appendChild(option);
    });
  }

  // ---------------------------------------------------------------------
  // Date / geo helpers
  // ---------------------------------------------------------------------

  // Delegates to filter-engine's own haversineKm (the pure/tested copy) so
  // there's exactly one implementation, not two that could drift apart.
  function haversineKm(lat1, lng1, lat2, lng2) {
    return FE.haversineKm(lat1, lng1, lat2, lng2);
  }

  // The distance filter falls back to 강남역 whenever real geolocation isn't
  // available/granted — always disclosed honestly via the *-base-caption UI
  // (base.source), never presented as the user's real location. This is
  // independent from the map's initial nationwide overview.
  function getBasePoint() {
    if (state.userLocation) return { lat: state.userLocation.lat, lng: state.userLocation.lng, source: "user" };
    return { lat: GANGNAM_STATION.lat, lng: GANGNAM_STATION.lng, source: "gangnam" };
  }

  // The committed data can be up to a day old, so the client re-checks
  // "already ended" against the browser's own KST date, not just the
  // collector's snapshot. en-US with these options formats as YYYY-MM-DD-ish parts.
  function getTodayKST() {
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
      const lookup = {};
      parts.forEach(part => { lookup[part.type] = part.value; });
      if (!lookup.year || !lookup.month || !lookup.day) return null;
      return `${lookup.year}-${lookup.month}-${lookup.day}`;
    } catch (error) {
      return null;
    }
  }

  // ---------------------------------------------------------------------
  // Data fetch
  // ---------------------------------------------------------------------

  function fetchData() {
    return dataLoader.fetchJsonPreferGz(config.dataUrl)
      .then(json => {
        if (!json || typeof json !== "object" || !json.meta || typeof json.meta !== "object" || !Array.isArray(json.items)) {
          throw new Error("invalid data shape");
        }
        state.data = json;
        state.loadError = false;
        state.items = json.items.map(FE.normalizeItemFacets);
        state.itemsById = new Map(state.items.map(item => [item.id, item]));
        recomputeDistanceById();
        filterController.render();
        renderAll();
        detailController.onDataReady();
      })
      .catch(() => {
        state.data = { meta: { generatedAt: null, window: { thisMonth: "", nextMonth: "" }, sources: [], filters: {}, totalCount: 0 }, items: [] };
        state.loadError = true;
        state.items = [];
        state.itemsById = new Map();
        filterController.render();
        renderAll();
        detailController.onDataReady();
      });
  }

  // ---------------------------------------------------------------------
  // Filtering / grouping / sorting / pagination
  // ---------------------------------------------------------------------

  function getFilteredItems() {
    return FE.filterItems(state.items, filterController.getFilters(), { todayKST: getTodayKST(), distanceById: state.distanceById });
  }

  function sortItems(items) {
    const filters = filterController.getFilters();
    return FE.sortItems(items, filters.sort, filters.sort === "distance" ? state.distanceById : null);
  }

  // Precomputed once per base-point/dataset change instead of recomputed
  // inside the sort/filter path on every call. Always computed from the
  // active base point (real geolocation if granted, else the honestly-
  // disclosed 강남역 fallback) — the distance FILTER needs a usable base
  // point even before geolocation is granted; the "sort by distance"
  // dropdown option stays gated on real geolocation separately (unchanged
  // from before this task).
  function recomputeDistanceById() {
    const base = getBasePoint();
    const map = new Map();
    state.items.forEach(item => {
      if (item.lat != null && item.lng != null) {
        map.set(item.id, haversineKm(base.lat, base.lng, item.lat, item.lng));
      }
    });
    state.distanceById = map;
    mapController.updateCaptions();
  }

  // ---------------------------------------------------------------------
  // Geolocation base-point state machine. Both entry points (the explicit
  // "내 위치" button and the on-demand distance-filter request) funnel
  // through applyGeolocationSuccess/applyGeolocationFailure so the base
  // point (state.userLocation / distanceById / user marker / map viewport
  // / both captions) is ALWAYS a complete, consistent two-way transition —
  // fallback->user on grant, and user->fallback again on a LATER denial
  // (e.g. permission revoked, or a second explicit "내 위치" click that this
  // time fails), never a stale mix of the two.
  // ---------------------------------------------------------------------

  // Re-centers/re-renders around whatever getBasePoint() currently
  // resolves to. Only called when the base point actually changed (not on
  // every failed attempt) to avoid redundant map/list churn.
  function focusMapAroundBasePoint(radiusM) {
    mapController.focusAround(getBasePoint(), radiusM);
  }

  function applyBasePointChange(viewportRadiusM) {
    recomputeDistanceById(); // also refreshes the shared map/distance captions
    listController.resetPage();
    if (mapController.isInitialized()) {
      // fitBounds reliably changes the view here; the map controller's
      // moveend listener reconciles markers once the view settles, so this
      // transition does not rebuild the same marker set twice.
      focusMapAroundBasePoint(viewportRadiusM || config.baseViewportRadiusM);
      if (state.userLocation) mapController.renderUserMarker();
      else mapController.clearUserMarker();
    }
    listController.render();
  }

  function applyGeolocationSuccess(position, options) {
    state.userLocation = { lat: position.coords.latitude, lng: position.coords.longitude };
    state.geolocationRequested = true;
    elements.sortOptionDistance.disabled = false;
    applyBasePointChange(options && options.viewportRadiusM);
  }

  // hadUserLocation distinguishes "never had a location" (nothing to
  // revert — a distance chip's first, still-pending request, or a plain
  // first-time denial) from "HAD a location, now lost it" (a genuine
  // user->fallback transition that must actually recenter/re-render).
  function applyGeolocationFailure(options) {
    const hadUserLocation = Boolean(state.userLocation);
    state.userLocation = null;
    state.geolocationRequested = true;
    elements.sortOptionDistance.disabled = true;
    // The distance sort is about to become unselectable/meaningless (no
    // real location left to sort from) — reset it back to date, both in
    // state AND the <select>'s own value, not just the <option>'s disabled
    // flag while state/UI stay stuck pointing at a now-invalid selection.
    filterController.resetDistanceSort();
    if (hadUserLocation) applyBasePointChange(options && options.viewportRadiusM);
    else if (options && options.viewportRadiusM) focusMapAroundBasePoint(options.viewportRadiusM);
  }

  // A distance chip was just activated with no real geolocation yet:
  // request it once. geolocationRequested is set synchronously (before the
  // async call resolves) so a second rapid distance-chip tap can't fire a
  // concurrent duplicate request; an explicit "내 위치" click is NEVER
  // gated by this flag (see locateUser) and may always retry.
  function requestGeolocationForDistanceFilter() {
    if (state.userLocation || state.geolocationRequested || !navigator.geolocation) return;
    state.geolocationRequested = true;
    navigator.geolocation.getCurrentPosition(
      position => applyGeolocationSuccess(position),
      () => applyGeolocationFailure(),
      { timeout: config.geolocationTimeoutMs }
    );
  }

  // ---------------------------------------------------------------------
  // Data info tab
  // ---------------------------------------------------------------------

  function formatDateTime(iso) {
    if (!iso) return "";
    return iso.replace("T", " ").replace(/\+.*$/, "");
  }

  function renderInfoTab() {
    const text = t();
    const meta = (state.data && state.data.meta) || {};

    elements.dataInfoIntro.textContent = text.dataInfoIntro;

    clearChildren(elements.dataInfoSources);
    (meta.sources || []).forEach(source => {
      const li = document.createElement("li");

      if (isHttpUrl(source.url)) {
        const link = document.createElement("a");
        link.href = source.url;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = source.name;
        li.appendChild(link);
      } else {
        const nameSpan = document.createElement("span");
        nameSpan.textContent = source.name;
        li.appendChild(nameSpan);
      }

      const detail = document.createElement("span");
      let line = ` — ${text.dataInfoSourceFetchedLabel} ${source.fetchedCount}, ${text.dataInfoSourceKeptLabel} ${source.keptCount}`;
      if (source.lastSuccessAt) line += `, ${text.dataInfoLastSuccessLabel} ${formatDateTime(source.lastSuccessAt)}`;
      if (typeof source.enrichmentCoverage === "number") {
        line += `, ${text.dataInfoEnrichmentLabel} ${Math.round(source.enrichmentCoverage * 100)}%`;
      }
      if (source.error) line += ` (${text.dataInfoSourceErrorLabel}: ${source.error})`;
      if (source.truncated) line += ` — ${text.dataInfoTruncatedLabel}`;

      const sourceAge = source.lastSuccessAt ? Date.now() - new Date(source.lastSuccessAt).getTime() : null;
      const isStale = Boolean(source.error) || !source.lastSuccessAt || (sourceAge != null && sourceAge > config.staleThresholdMs);
      if (isStale) {
        li.classList.add("is-stale");
        if (sourceAge != null && sourceAge > config.staleThresholdMs) line += ` — ${text.dataInfoSourceStaleLabel}`;
      }

      detail.textContent = line;
      li.appendChild(detail);

      elements.dataInfoSources.appendChild(li);
    });

    clearChildren(elements.dataInfoFilters);
    const filters = meta.filters || {};
    Object.keys(filters).forEach(key => {
      const dd = document.createElement("dd");
      dd.textContent = filters[key];
      elements.dataInfoFilters.appendChild(dd);
    });

    elements.dataInfoGenerated.textContent = `${text.dataInfoGeneratedAtLabel}: ${formatDateTime(meta.generatedAt)}`;
    const window = meta.window || {};
    elements.dataInfoWindow.textContent = `${text.dataInfoWindowLabel}: ${window.from || ""} ~ ${window.to || ""}`;
    elements.dataInfoTotal.textContent = `${text.dataInfoTotalLabel}: ${meta.totalCount != null ? meta.totalCount : 0}`;
  }

  // Separate from the stale badge: list-complete/detail-partial data is not
  // "stale" — it is fully fresh but still filling in optional detail fields
  // in the background. Surfacing that as an enrichment note (not a stale
  // warning) keeps the two failure modes distinguishable.
  function updateEnrichmentNote() {
    const text = t();
    const sources = (state.data && state.data.meta && state.data.meta.sources) || [];
    const culturePortal = sources.find(source => source.id === "culture-portal");
    if (culturePortal && !culturePortal.error && typeof culturePortal.enrichmentCoverage === "number" && culturePortal.enrichmentCoverage < 1) {
      elements.enrichmentNote.hidden = false;
      elements.enrichmentNote.textContent = text.enrichmentNoteTemplate
        .replace("{sourceName}", culturePortal.name)
        .replace("{percent}", String(Math.round(culturePortal.enrichmentCoverage * 100)));
    } else {
      elements.enrichmentNote.hidden = true;
    }
  }

  // ---------------------------------------------------------------------
  // Tabs
  // ---------------------------------------------------------------------

  function activateTab(tabName) {
    Object.keys(elements.tabButtons).forEach(key => {
      const isActive = key === tabName;
      elements.tabButtons[key].classList.toggle("is-active", isActive);
      elements.tabButtons[key].setAttribute("aria-selected", String(isActive));
      elements.tabPanels[key].hidden = !isActive;
    });

    document.documentElement.classList.toggle("is-data-info-open", tabName === "info");
    if (elements.dataInfoButton) elements.dataInfoButton.setAttribute("aria-expanded", String(tabName === "info"));
    if (elements.mobileListHandle) elements.mobileListHandle.classList.toggle("is-active", tabName === "list");
    if (elements.mobileMyLocationHandle) elements.mobileMyLocationHandle.classList.toggle("is-active", tabName === "map");

    if (tabName === "map") {
      mapController.ensureMap();
      window.setTimeout(() => {
        mapController.invalidateSize();
      }, 0);
      mapController.renderMarkers();
    }
  }

  // ---------------------------------------------------------------------
  // Geolocation
  // ---------------------------------------------------------------------

  // Explicit "현재 위치로 이동" click. Unlike requestGeolocationForDistanceFilter,
  // this is NEVER gated on state.geolocationRequested — a deliberate button
  // press may always retry, even right after an earlier denial (from
  // either entry point). Its outcome still funnels through the shared
  // applyGeolocationSuccess/applyGeolocationFailure state machine, so a
  // denial here correctly reverts an existing user location back to the
  // 강남역 fallback (not just leave stale state behind).
  function locateUser(options) {
    const text = t();
    elements.locateStatus.textContent = text.locatingMessage;

    if (!navigator.geolocation) {
      elements.locateStatus.textContent = text.locationUnavailableMessage;
      applyGeolocationFailure(options);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      position => {
        elements.locateStatus.textContent = "";
        applyGeolocationSuccess(position, options);
      },
      error => {
        if (error && error.code === 1) {
          // PERMISSION_DENIED
          elements.locateStatus.textContent = text.locationDeniedMessage;
        } else if (error && error.code === 3) {
          // TIMEOUT
          elements.locateStatus.textContent = text.locationTimeoutMessage;
        } else {
          // POSITION_UNAVAILABLE or unknown
          elements.locateStatus.textContent = text.locationUnavailableMessage;
        }
        applyGeolocationFailure(options);
      },
      { timeout: config.geolocationTimeoutMs }
    );
  }

  function showDefaultMap() {
    activateTab("map");
    // On a phone, foreground the actual map rather than leave it below the
    // title and sticky handles. Desktop keeps its current scroll position.
    if (window.matchMedia("(max-width: 640px)").matches && elements.mapContainer && typeof elements.mapContainer.scrollIntoView === "function") {
      window.setTimeout(() => elements.mapContainer.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
    }
  }

  function goToCurrentLocation() {
    filterController.closePanel({ skipFocusReturn: true });
    showDefaultMap();
    // Keep the Korea-wide overview while the browser resolves the location.
    // Success focuses the real coordinates through applyBasePointChange;
    // failure explicitly focuses the disclosed 강남역 fallback through
    // applyGeolocationFailure. This avoids a misleading flash to 강남역
    // before the user's actual location has been returned.
    locateUser({ viewportRadiusM: config.myLocationViewportRadiusM });
  }

  // ---------------------------------------------------------------------
  // Full render
  // ---------------------------------------------------------------------

  function renderFilteredViews() {
    listController.render();
    mapController.renderMarkers();
  }

  function renderAll() {
    renderFilteredViews();
    renderInfoTab();
    updateEnrichmentNote();
  }

  function renderText(updateDocumentMetadata = false) {
    const text = t();
    document.documentElement.lang = state.locale;
    if (updateDocumentMetadata) {
      document.title = text.title;
      document.querySelector('meta[name="description"]').setAttribute("content", text.description);
    }
    elements.languageSelect.setAttribute("aria-label", text.languageLabel);
    renderLanguageOptions();

    setText("app-title", text.appTitle);
    elements.pageDisclaimer.textContent = text.pageDisclaimer;

    elements.tabButtons.list.textContent = text.tabListLabel;
    elements.tabButtons.map.textContent = text.tabMapLabel;
    elements.tabButtons.info.textContent = text.tabInfoLabel;
    if (elements.dataInfoButton) {
      elements.dataInfoButton.setAttribute("aria-label", text.dataInfoTitle);
      elements.dataInfoButton.setAttribute("title", text.dataInfoTitle);
    }

    filterController.localize(text);

    setText("this-month-heading", text.thisMonthHeading);
    setText("next-month-heading", text.nextMonthHeading);

    elements.listPagePrev.textContent = text.paginationPrevLabel;
    elements.listPageNext.textContent = text.paginationNextLabel;
    elements.listPagination.setAttribute("aria-label", text.paginationNavLabel);

    setText("data-info-title", text.dataInfoTitle);
    setText("data-info-sources-heading", text.dataInfoSourcesHeading);
    setText("data-info-filter-heading", text.dataInfoFilterHeading);
    setText("data-info-close-button", text.closeButtonLabel);

    setText("detail-close-button", text.closeButtonLabel);

    renderAll();
    window.dispatchEvent(new CustomEvent("microregalo:localechange", { detail: { locale: state.locale } }));
  }

  // ---------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------

  function bindEvents() {
    elements.languageSelect.addEventListener("change", () => {
      state.locale = elements.languageSelect.value;
      localStorage.setItem(storageKey, state.locale);
      renderText(true);
    });
    Object.keys(elements.tabButtons).forEach(key => {
      elements.tabButtons[key].addEventListener("click", () => activateTab(key));
    });
    elements.dataInfoButton.addEventListener("click", () => activateTab("info"));
    elements.dataInfoCloseButton.addEventListener("click", () => activateTab("list"));
    filterController.bind();
    listController.bind();
    detailController.bind();
    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      if (detailController.isOpen()) detailController.close();
      else if (filterController.isPanelOpen()) filterController.closePanel();
    });
  }

  bindEvents();
  renderText();
  fetchData();
})();
