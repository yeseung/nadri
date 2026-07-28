// Leaflet-specific map lifecycle and marker reconciliation. The app supplies
// filtered data, localized text, and callbacks; this controller owns no app
// filter/modal state and can therefore be tested with a small fake Leaflet.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MICROREGALO_NADRI_MAP_CONTROLLER = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  function clusterMapItems(items, map, radiusPx) {
    if (!map || typeof map.latLngToContainerPoint !== "function") {
      return items.map(item => ({ items: [item], key: item.id, lat: item.lat, lng: item.lng }));
    }
    const radiusSquared = radiusPx * radiusPx;
    const groups = [];
    items.forEach(item => {
      const point = map.latLngToContainerPoint([item.lat, item.lng]);
      let group = null;
      for (const candidate of groups) {
        const dx = point.x - candidate.point.x;
        const dy = point.y - candidate.point.y;
        if (dx * dx + dy * dy <= radiusSquared) {
          group = candidate;
          break;
        }
      }
      if (!group) {
        groups.push({ items: [item], point: { x: point.x, y: point.y }, lat: item.lat, lng: item.lng });
        return;
      }
      const count = group.items.length;
      group.items.push(item);
      group.point.x = (group.point.x * count + point.x) / (count + 1);
      group.point.y = (group.point.y * count + point.y) / (count + 1);
      group.lat = (group.lat * count + item.lat) / (count + 1);
      group.lng = (group.lng * count + item.lng) / (count + 1);
    });
    return groups.map(group => Object.assign(group, {
      key: JSON.stringify(group.items.map(item => item.id).sort())
    }));
  }

  function createMapController(dependencies) {
    const {
      L,
      FE,
      config,
      elements,
      getText,
      getFilteredItems,
      getUserLocation,
      getDistanceById,
      getBasePoint,
      formatDistance,
      formatItemPlace,
      formatItemPeriod,
      buildEventMetaSummary,
      onOpenDetail
    } = dependencies;
    const state = {
      map: null,
      bounds: null,
      markersByItemId: new Map(),
      clusterMarkersByKey: new Map(),
      selectedClusterItemId: null,
      userMarker: null
    };

    function getMapBoundsPlain() {
      if (!state.map || typeof state.map.getBounds !== "function") return null;
      const bounds = state.map.getBounds();
      return { north: bounds.getNorth(), south: bounds.getSouth(), east: bounds.getEast(), west: bounds.getWest() };
    }

    function isInitialized() {
      return Boolean(state.map);
    }

    function ensureMap() {
      if (state.map) return;
      state.map = L.map(elements.mapContainer, {
        center: config.fallbackCenter,
        zoom: config.fallbackZoom,
        zoomControl: false
      });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap contributors",
        maxZoom: 19
      }).addTo(state.map);
      state.bounds = getMapBoundsPlain();
      state.map.on("moveend", () => {
        state.bounds = getMapBoundsPlain();
        renderMarkers();
      });
      if (getUserLocation()) renderUserMarker();
      updateCaptions();
    }

    function invalidateSize() {
      if (state.map && typeof state.map.invalidateSize === "function") state.map.invalidateSize();
    }

    function focusAround(base, radiusM) {
      if (!state.map || !base) return;
      state.map.fitBounds(L.latLng(base.lat, base.lng).toBounds(radiusM * 2));
    }

    function buildPopupContent(item) {
      const text = getText();
      const wrap = document.createElement("div");
      wrap.className = "map-popup";

      const title = document.createElement("strong");
      title.textContent = item.title;
      wrap.appendChild(title);
      wrap.appendChild(buildEventMetaSummary(item, text, "map-popup-meta"));

      const place = document.createElement("div");
      place.textContent = formatItemPlace(item);
      wrap.appendChild(place);

      const period = document.createElement("div");
      period.textContent = formatItemPeriod(item);
      wrap.appendChild(period);

      const distanceById = getDistanceById();
      // The fallback distance base is useful for filtering, but displaying a
      // distance in a popup promises proximity to the visitor. Preserve the
      // former UI contract: show it only after real geolocation succeeds.
      if (getUserLocation() && distanceById && distanceById.has(item.id)) {
        const distance = document.createElement("div");
        distance.textContent = formatDistance(distanceById.get(item.id));
        wrap.appendChild(distance);
      }

      const detailButton = document.createElement("button");
      detailButton.type = "button";
      detailButton.className = "map-popup-detail-button";
      detailButton.textContent = text.detailButtonLabel;
      detailButton.addEventListener("click", () => onOpenDetail(item));
      wrap.appendChild(detailButton);
      return wrap;
    }

    function renderUserMarker() {
      const userLocation = getUserLocation();
      if (!state.map || !userLocation) return;
      if (state.userMarker) {
        state.userMarker.setLatLng([userLocation.lat, userLocation.lng]);
        return;
      }
      const icon = L.divIcon({
        className: "user-dot",
        iconSize: [18, 18],
        iconAnchor: [9, 9],
        html: '<span class="user-dot-core"></span>'
      });
      state.userMarker = L.marker([userLocation.lat, userLocation.lng], { icon, interactive: false });
      state.userMarker.addTo(state.map);
    }

    function clearUserMarker() {
      if (!state.userMarker) return;
      state.userMarker.remove();
      state.userMarker = null;
    }

    function buildMapPinIcon(category) {
      return L.divIcon({
        className: `map-pin map-pin-${category}`,
        iconSize: [30, 42],
        iconAnchor: [15, 38],
        html: '<span class="map-pin-head"></span><span class="map-pin-tip"></span>'
      });
    }

    function buildMapClusterIcon(count) {
      return L.divIcon({
        className: "map-cluster",
        iconSize: [30, 42],
        iconAnchor: [15, 38],
        html: '<span class="map-pin-head"></span><span class="map-pin-tip"></span>' +
          `<span class="map-cluster-count" aria-hidden="true">${count}</span>`
      });
    }

    function addMapMarker(item, position) {
      const marker = L.marker(position || [item.lat, item.lng], { icon: buildMapPinIcon(item.category) });
      marker.bindPopup(buildPopupContent(item));
      marker.on("popupclose", () => {
        if (state.selectedClusterItemId !== item.id) return;
        state.selectedClusterItemId = null;
        renderMarkers();
      });
      marker.addTo(state.map);
      state.markersByItemId.set(item.id, marker);
    }

    function selectClusterItem(item) {
      state.selectedClusterItemId = item.id;
      renderMarkers();
      const marker = state.markersByItemId.get(item.id);
      if (marker && typeof marker.openPopup === "function") marker.openPopup();
    }

    function buildClusterPopupContent(group) {
      const text = getText();
      const wrap = document.createElement("div");
      wrap.className = "map-cluster-popup";
      const description = document.createElement("p");
      description.className = "map-cluster-popup-title";
      description.textContent = text.mapClusterTitle.replace("{count}", String(group.items.length));
      wrap.appendChild(description);
      const select = document.createElement("select");
      select.className = "map-cluster-popup-select";
      select.setAttribute("aria-label", description.textContent);
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.disabled = true;
      placeholder.selected = true;
      placeholder.textContent = text.mapClusterSelectPlaceholder;
      select.appendChild(placeholder);
      group.items.forEach(item => {
        const option = document.createElement("option");
        option.value = item.id;
        option.textContent = item.title;
        select.appendChild(option);
      });
      select.addEventListener("change", () => {
        const selected = group.items.find(item => item.id === select.value);
        if (selected) selectClusterItem(selected);
      });
      wrap.appendChild(select);
      return wrap;
    }

    function addMapClusterMarker(group) {
      const text = getText();
      const count = group.items.length;
      const marker = L.marker([group.lat, group.lng], {
        icon: buildMapClusterIcon(count),
        title: text.mapClusterTitle.replace("{count}", String(count))
      });
      marker.bindPopup(buildClusterPopupContent(group));
      marker.on("click", () => {
        if (count < config.mapClusterZoomThreshold || typeof state.map.setView !== "function") return;
        const zoom = typeof state.map.getZoom === "function" ? state.map.getZoom() : config.fallbackZoom;
        const maxZoom = typeof state.map.getMaxZoom === "function" ? state.map.getMaxZoom() : 19;
        const targetZoom = Math.min(maxZoom, zoom + config.mapClusterClickZoomStep);
        if (targetZoom <= zoom) return;
        marker.closePopup();
        state.map.setView([group.lat, group.lng], targetZoom, { animate: true });
      });
      marker.addTo(state.map);
      state.clusterMarkersByKey.set(group.key, marker);
    }

    function renderMarkers() {
      if (!state.map) return;
      const allGeoItems = getFilteredItems().filter(item => item.lat != null && item.lng != null);
      const inViewport = FE.filterItemsWithinBounds(allGeoItems, state.bounds);
      const selectedItem = state.selectedClusterItemId && allGeoItems.find(item => item.id === state.selectedClusterItemId);
      if (!selectedItem) state.selectedClusterItemId = null;
      const itemsForGroups = selectedItem && !inViewport.some(item => item.id === selectedItem.id)
        ? inViewport.concat(selectedItem)
        : inViewport;
      const groups = clusterMapItems(itemsForGroups, state.map, config.mapClusterRadiusPx);
      const desiredItems = new Map();
      const desiredClusters = new Map();
      groups.forEach(group => {
        const selectedInGroup = selectedItem && group.items.find(item => item.id === selectedItem.id);
        if (selectedInGroup) {
          desiredItems.set(selectedInGroup.id, { item: selectedInGroup, position: [selectedInGroup.lat, selectedInGroup.lng] });
        } else if (group.items.length === 1) {
          desiredItems.set(group.items[0].id, { item: group.items[0], position: [group.items[0].lat, group.items[0].lng] });
        } else {
          desiredClusters.set(group.key, group);
        }
      });

      for (const [itemId, marker] of state.markersByItemId) {
        const desired = desiredItems.get(itemId);
        if (!desired) {
          marker.remove();
          state.markersByItemId.delete(itemId);
        } else if (typeof marker.setLatLng === "function") {
          marker.setLatLng(desired.position);
        }
      }
      for (const [key, marker] of state.clusterMarkersByKey) {
        if (!desiredClusters.has(key)) {
          marker.remove();
          state.clusterMarkersByKey.delete(key);
        }
      }
      desiredItems.forEach(({ item, position }) => {
        if (!state.markersByItemId.has(item.id)) addMapMarker(item, position);
      });
      desiredClusters.forEach(group => {
        if (!state.clusterMarkersByKey.has(group.key)) addMapClusterMarker(group);
      });

      const text = getText();
      elements.mapViewportCaption.hidden = false;
      elements.mapViewportCaption.textContent = text.mapViewportCountCaption
        .replace("{shown}", String(inViewport.length))
        .replace("{total}", String(inViewport.length));
    }

    function updateCaptions() {
      const text = getText();
      const base = getBasePoint();
      const baseLabel = base.source === "user" ? text.baseUsingMyLocation : text.baseUsingGangnam;
      elements.mapBaseCaption.hidden = false;
      elements.mapBaseCaption.textContent = baseLabel;
      elements.distanceBaseCaption.textContent = baseLabel;
    }

    return {
      ensureMap,
      invalidateSize,
      isInitialized,
      focusAround,
      renderMarkers,
      renderUserMarker,
      clearUserMarker,
      updateCaptions
    };
  }

  return { createMapController, clusterMapItems };
});
