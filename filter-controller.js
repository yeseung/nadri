(function (root, factory) {
  const api = factory(root && root.document);
  if (root) root.MICROREGALO_NADRI_FILTER_CONTROLLER = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis, function (defaultDocument) {
  "use strict";

  const FILTER_FACETS = [
    { facet: "date", fieldsetId: "date-fieldset", handleId: "handle-date" },
    { facet: "region", fieldsetId: "region-fieldset", handleId: "handle-region" },
    { facet: "category", fieldsetId: "category-fieldset", handleId: "handle-category" },
    { facet: "age", fieldsetId: "age-fieldset", handleId: "handle-age" },
    { facet: "audience", fieldsetId: "audience-fieldset", handleId: "handle-audience" },
    { facet: "price", fieldsetId: "price-fieldset", handleId: "handle-price" },
    { facet: "distance", fieldsetId: "distance-fieldset", handleId: "handle-distance" }
  ];
  const UTILITY_PANELS = [
    { facet: "search", fieldsetId: "search-panel", handleId: "handle-search" },
    { facet: "sort", fieldsetId: "sort-panel", handleId: "handle-sort" }
  ];
  const PANELS = FILTER_FACETS.concat(UTILITY_PANELS);

  function normalizeDateRange(start, end) {
    if (!start && end) return { start: end, end: "" };
    if (start && end && end < start) return { start: end, end: start };
    return { start: start || "", end: end || "" };
  }

  function selectedCount(filters, facet) {
    if (facet === "date") return filters.dateStart ? 1 : 0;
    const values = filters[facet];
    return values && typeof values.size === "number" ? values.size : 0;
  }

  function localDateInputValue(date) {
    const localMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return new Date(localMidnight.getTime() - localMidnight.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function createFilterController(options) {
    const document = options.document || defaultDocument;
    const window = options.window || (typeof globalThis !== "undefined" ? globalThis.window : null);
    const elements = options.elements;
    const FE = options.FE;
    const getText = options.getText;
    const getItems = options.getItems;
    const getData = options.getData;
    const onFiltersChanged = options.onFiltersChanged || function () {};
    const onRequestDistanceLocation = options.onRequestDistanceLocation || function () {};
    const onShowMap = options.onShowMap || function () {};
    const isMapActive = options.isMapActive || function () { return false; };
    const onShowList = options.onShowList || function () {};
    const onGoToCurrentLocation = options.onGoToCurrentLocation || function () {};

    const filters = {
      region: new Set(),
      category: new Set(),
      age: new Set(),
      audience: new Set(),
      price: new Set(),
      distance: new Set(),
      dateStart: "",
      dateEnd: "",
      search: "",
      sort: "date"
    };
    const panelState = { mode: "closed", fieldsetId: null };

    function clearChildren(element) {
      while (element && element.firstChild) element.removeChild(element.firstChild);
    }

    function setText(id, value) {
      const element = document.getElementById(id);
      if (element) element.textContent = value;
    }

    function buildChipButton(facet, value, label) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "chip";
      button.dataset.facet = facet;
      button.dataset.value = value;
      button.setAttribute("aria-pressed", String(filters[facet].has(value)));
      button.textContent = label;
      return button;
    }

    function renderRegionChips(text) {
      if (!elements.regionChipGroup) return;
      clearChildren(elements.regionChipGroup);
      const regions = Array.from(new Set(getItems().map(item => item.sido).filter(Boolean))).sort();
      const fragment = document.createDocumentFragment();
      regions.forEach(region => fragment.appendChild(buildChipButton("region", region, region)));
      fragment.appendChild(buildChipButton("region", FE.UNKNOWN_REGION_KEY, text.filterRegionUnknown));
      elements.regionChipGroup.appendChild(fragment);
    }

    function updateBadges() {
      FILTER_FACETS.forEach(({ facet, handleId }) => {
        const count = selectedCount(filters, facet);
        const handle = document.getElementById(handleId);
        if (handle) handle.classList.toggle("has-selection", count > 0);
        const badge = document.getElementById(`${handleId}-count`);
        if (badge) {
          badge.textContent = String(count);
          badge.hidden = count === 0;
        }
      });
      [["handle-search", Boolean(filters.search.trim())], ["handle-sort", filters.sort !== "date"]]
        .forEach(([handleId, isSelected]) => {
          const count = isSelected ? 1 : 0;
          const handle = document.getElementById(handleId);
          if (handle) handle.classList.toggle("has-selection", count > 0);
          const badge = document.getElementById(`${handleId}-count`);
          if (badge) {
            badge.textContent = String(count);
            badge.hidden = count === 0;
          }
        });
    }

    function updatePressedStates() {
      if (elements.filterBar) {
        elements.filterBar.querySelectorAll(".chip[data-facet]").forEach(button => {
          const values = filters[button.dataset.facet];
          const pressed = Boolean(values && values.has(button.dataset.value));
          button.setAttribute("aria-pressed", String(pressed));
          button.classList.toggle("is-selected", pressed);
        });
      }
      updateBadges();
    }

    function notifyChanged(reason) {
      updatePressedStates();
      onFiltersChanged(reason || "filters");
    }

    function toggleFacetValue(facet, value) {
      const values = filters[facet];
      if (!values) return;
      if (facet === "distance") {
        const wasActive = values.has(value);
        values.clear();
        if (!wasActive) {
          values.add(value);
          onRequestDistanceLocation();
        }
      } else if (values.has(value)) {
        values.delete(value);
      } else {
        if (facet === "region") filters.distance.clear();
        values.add(value);
      }
      notifyChanged("filters");
    }

    function clearAll() {
      ["region", "category", "age", "audience", "price", "distance"].forEach(facet => filters[facet].clear());
      filters.dateStart = "";
      filters.dateEnd = "";
      filters.search = "";
      filters.sort = "date";
      if (elements.dateStartInput) elements.dateStartInput.value = "";
      if (elements.dateEndInput) elements.dateEndInput.value = "";
      if (elements.searchInput) elements.searchInput.value = "";
      if (elements.sortSelect) elements.sortSelect.value = "date";
      notifyChanged("filters");
    }

    function configureDateInputs() {
      const data = getData();
      const dateWindow = data && data.meta && data.meta.window;
      if (!dateWindow || !elements.dateStartInput || !elements.dateEndInput) return;
      [elements.dateStartInput, elements.dateEndInput].forEach(input => {
        input.min = dateWindow.from || "";
        input.max = dateWindow.to || "";
      });
    }

    function applyDateInputs() {
      if (!elements.dateStartInput || !elements.dateEndInput) return;
      const range = normalizeDateRange(elements.dateStartInput.value || "", elements.dateEndInput.value || "");
      elements.dateStartInput.value = range.start;
      elements.dateEndInput.value = range.end;
      filters.dateStart = range.start;
      filters.dateEnd = range.end;
      notifyChanged("filters");
    }

    function selectNextWeek() {
      if (!elements.dateStartInput || !elements.dateEndInput) return;
      const start = new Date();
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
      elements.dateStartInput.value = localDateInputValue(start);
      elements.dateEndInput.value = localDateInputValue(end);
      applyDateInputs();
    }

    function syncPanelTop() {
      const handles = document.getElementById("mobile-filter-handles");
      const rootStyle = document.documentElement && document.documentElement.style;
      if (!handles || typeof handles.getBoundingClientRect !== "function" || !rootStyle) return;
      const handleRect = handles.getBoundingClientRect();
      const edgeBottom = Array.from(handles.querySelectorAll(".mobile-filter-edge"))
        .reduce((bottom, edge) => Math.max(bottom, edge.getBoundingClientRect().bottom), handleRect.bottom);
      const panelTop = Math.max(0, Math.round(handleRect.top));
      rootStyle.setProperty("--mobile-filter-panel-top", `${panelTop}px`);
      rootStyle.setProperty("--mobile-filter-panel-clearance", `${Math.max(0, Math.round(edgeBottom) - panelTop)}px`);
    }

    function syncPanelInertState() {
      PANELS.forEach(({ fieldsetId }) => {
        const panel = document.getElementById(fieldsetId);
        if (!panel) return;
        if (panelState.fieldsetId === fieldsetId) panel.removeAttribute("inert");
        else panel.setAttribute("inert", "");
      });
    }

    function activeTriggerFor(fieldsetId) {
      const config = PANELS.find(panel => panel.fieldsetId === fieldsetId);
      return config ? document.getElementById(config.handleId) : null;
    }

    function closePanel(options) {
      if (panelState.mode === "closed") return;
      const fieldsetId = panelState.fieldsetId;
      const panel = document.getElementById(fieldsetId);
      if (panel) panel.classList.remove("is-drawer-open");
      document.querySelectorAll(`[aria-controls="${fieldsetId}"]`).forEach(trigger => trigger.setAttribute("aria-expanded", "false"));
      if (elements.mobileFilterBackdrop) elements.mobileFilterBackdrop.hidden = true;
      panelState.mode = "closed";
      panelState.fieldsetId = null;
      syncPanelInertState();
      if (!(options && options.skipFocusReturn)) activeTriggerFor(fieldsetId)?.focus();
    }

    function openPanel(fieldsetId) {
      if (panelState.fieldsetId === fieldsetId && panelState.mode !== "closed") {
        closePanel();
        return;
      }
      if (panelState.mode !== "closed") closePanel({ skipFocusReturn: true });
      const panel = document.getElementById(fieldsetId);
      const trigger = activeTriggerFor(fieldsetId);
      if (!panel || !trigger) return;
      syncPanelTop();
      panelState.mode = "drawer";
      panelState.fieldsetId = fieldsetId;
      panel.classList.add("is-drawer-open");
      document.querySelectorAll(`[aria-controls="${fieldsetId}"]`).forEach(item => item.setAttribute("aria-expanded", "true"));
      if (elements.mobileFilterBackdrop) elements.mobileFilterBackdrop.hidden = false;
      syncPanelInertState();
      const firstControl = panel.querySelector("#go-to-current-location-button") || panel.querySelector(".chip") || panel.querySelector("input") || panel.querySelector("select");
      if (firstControl) firstControl.focus();
    }

    function localize(text) {
      const labels = [
        ["filter-region-label", text.filterRegionLabel], ["filter-date-label", text.filterDateLabel],
        ["date-start-label", text.dateStartLabel], ["date-end-label", text.dateEndLabel],
        ["date-range-hint", text.dateRangeHint], ["date-next-week-button", text.dateNextWeekButton],
        ["date-clear-button", text.clearDateButton], ["filter-category-label", text.filterCategoryLabel],
        ["category-chip-exhibition", text.categoryExhibition], ["category-chip-education", text.categoryEducation],
        ["category-chip-performance", text.categoryPerformance], ["category-chip-festival", text.categoryFestival], ["category-chip-etc", text.categoryEtc],
        ["filter-age-label", text.filterAgeLabel], ["age-chip-infant", text.ageInfant], ["age-chip-elementary", text.ageElementary], ["age-chip-teen", text.ageTeen], ["age-chip-adult", text.ageAdult], ["age-chip-unknown", text.ageUnknown],
        ["filter-audience-label", text.filterAudienceLabel], ["audience-chip-child", text.audienceChild], ["audience-chip-teen", text.audienceTeen], ["audience-chip-adult", text.audienceAdult], ["audience-chip-family", text.audienceFamily], ["audience-chip-anyone", text.audienceAnyone], ["audience-chip-unknown", text.audienceUnknown],
        ["filter-price-label", text.filterPriceLabel], ["price-chip-free", text.priceFreeLabel], ["price-chip-paid-under-5000", text.priceUnderFiveThousandLabel], ["price-chip-paid-5000s", text.priceFiveToTenThousandLabel], ["price-chip-paid-10000-plus", text.priceTenThousandPlusLabel], ["price-chip-unknown", text.priceUnknownLabel],
        ["filter-distance-label", text.filterDistanceLabel], ["distance-chip-5km", text.distanceWithin5km], ["distance-chip-10km", text.distanceWithin10km], ["distance-chip-20km", text.distanceWithin20km],
        ["handle-clear-all-label", text.clearFiltersButton], ["handle-list-label", text.tabListLabel], ["handle-search-label", text.searchLabel], ["handle-sort-label", text.sortLabel],
        ["search-label", text.searchLabel], ["sort-label", text.sortLabel], ["sort-option-date", text.sortByDate], ["sort-option-distance", text.sortByDistance], ["go-to-current-location-button", text.goToCurrentLocationButton]
      ];
      labels.forEach(([id, value]) => setText(id, value));
      FILTER_FACETS.forEach(({ facet, handleId }) => {
        const key = facet === "date" ? "filterDateLabel" : facet === "distance" ? "filterDistanceLabel" : facet === "region" ? "filterRegionLabel" : facet === "category" ? "filterCategoryLabel" : facet === "age" ? "filterAgeLabel" : facet === "audience" ? "filterAudienceLabel" : "filterPriceLabel";
        setText(`${handleId}-label`, text[key]);
      });
      if (elements.searchInput) elements.searchInput.setAttribute("placeholder", text.searchPlaceholder);
      configureDateInputs();
      renderRegionChips(text);
      updatePressedStates();
    }

    function bind() {
      elements.filterBar?.addEventListener("click", event => {
        if (event.target.closest("#go-to-current-location-button")) {
          onGoToCurrentLocation();
          return;
        }
        const chip = event.target.closest(".chip[data-facet]");
        if (chip) toggleFacetValue(chip.dataset.facet, chip.dataset.value);
      });
      elements.dateStartInput?.addEventListener("change", applyDateInputs);
      elements.dateEndInput?.addEventListener("change", applyDateInputs);
      elements.dateNextWeekButton?.addEventListener("click", selectNextWeek);
      elements.dateClearButton?.addEventListener("click", () => {
        if (elements.dateStartInput) elements.dateStartInput.value = "";
        if (elements.dateEndInput) elements.dateEndInput.value = "";
        applyDateInputs();
      });
      elements.searchInput?.addEventListener("input", () => {
        filters.search = elements.searchInput.value;
        notifyChanged("search");
      });
      elements.sortSelect?.addEventListener("change", () => {
        filters.sort = elements.sortSelect.value;
        notifyChanged("sort");
      });

      const handles = document.getElementById("mobile-filter-handles");
      handles?.addEventListener("click", event => {
        const handle = event.target.closest(".mobile-filter-handle[data-drawer-target]");
        if (!handle) return;
        if (handle.id === "handle-distance" && !isMapActive()) {
          closePanel({ skipFocusReturn: true });
          onShowMap();
        }
        openPanel(handle.dataset.drawerTarget);
      });
      elements.mobileListHandle?.addEventListener("click", () => {
        closePanel({ skipFocusReturn: true });
        onShowList();
      });
      elements.mobileClearAllHandle?.addEventListener("click", () => {
        clearAll();
        closePanel({ skipFocusReturn: true });
      });
      elements.mobileFilterBackdrop?.addEventListener("click", () => closePanel());
      window?.addEventListener("scroll", () => {
        if (panelState.mode === "drawer") syncPanelTop();
      }, { passive: true });
      window?.addEventListener("resize", syncPanelTop);
      syncPanelInertState();
    }

    return {
      bind,
      closePanel,
      getFilters: () => filters,
      isPanelOpen: () => panelState.mode !== "closed",
      localize,
      resetDistanceSort() {
        if (filters.sort !== "distance") return false;
        filters.sort = "date";
        if (elements.sortSelect) elements.sortSelect.value = "date";
        updateBadges();
        return true;
      },
      render() {
        const text = getText();
        configureDateInputs();
        renderRegionChips(text);
        updatePressedStates();
      }
    };
  }

  return { FILTER_FACETS, createFilterController, localDateInputValue, normalizeDateRange, selectedCount };
});
