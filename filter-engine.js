// Dependency-free filter/sort engine shared by nadri/app.js (as a UI
// adapter) and this file's own tests (tools/verify-nadri.js). Exposed to
// both window (browser) and module.exports (Node test harness).
//
// itemMatchesFilters implements the pure predicate: for each facet, an empty
// selection passes unconstrained; otherwise at least one selected value must
// intersect the item's value(s), and every constrained facet must pass
// (within-facet OR, cross-facet AND). Region/category/price are
// scalar-to-bucket intersections; age/audience are array intersections.
// search and the not-ended check are additional AND constraints.
(function (root, factory) {
  const engine = factory();
  if (typeof module === "object" && module.exports) module.exports = engine;
  if (typeof root !== "undefined") root.MICROREGALO_NADRI_FILTER_ENGINE = engine;
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this, function () {
  const AGE_GROUPS = ["infant", "elementary", "teen", "adult", "unknown"];
  const AUDIENCES = ["child", "teen", "adult", "family", "anyone", "unknown"];
  const CATEGORIES = ["exhibition", "education", "performance", "festival", "etc"];
  const PRICE_BANDS = ["free", "paid-under-5000", "paid-5000s", "paid-10000-plus", "unknown"];
  const UNKNOWN_REGION_KEY = "__unknown_region__";
  // Radius filters, not disjoint rings: selecting "10km" means "within
  // 10km of the base point", not "between 5 and 10km". The UI enforces
  // single-select (picking one replaces any other), but itemMatchesFilters
  // treats the facet generically as within-facet-OR like every other facet,
  // which collapses to the same result when only one is ever selected.
  const DISTANCE_BANDS = ["5km", "10km", "20km"];
  const DISTANCE_BAND_KM = { "5km": 5, "10km": 10, "20km": 20 };

  // Canonicalizes a raw facet array: keep only enum-valid values, dedupe,
  // then drop "unknown" if any real value survives (mirrors the server-side
  // schema rejection in tools/nadri-schema.js validateFacetArray — reads are
  // tolerant/canonicalizing here instead of rejecting, since this runs on
  // whatever payload the browser was actually served). Empty/all-invalid
  // input canonicalizes to ["unknown"], never "matches everything".
  function canonicalizeFacetArray(value, validEnum) {
    const filtered = (Array.isArray(value) ? value : []).filter(v => validEnum.includes(v));
    const unique = Array.from(new Set(filtered));
    if (unique.length === 0) return ["unknown"];
    if (unique.length > 1 && unique.includes("unknown")) return unique.filter(v => v !== "unknown");
    return unique;
  }

  // Client-boundary tolerant normalization: guarantees every item has a
  // valid, non-empty ageGroups/audiences/category, even a v1 payload served
  // directly with no `audiences` field at all (or a facet value outside the
  // current enum, or a logically-impossible unknown+known mix). Falls back
  // to "unknown"/"etc" rather than ever expanding to "matches everything".
  function normalizeItemFacets(item) {
    return Object.assign({}, item, {
      ageGroups: canonicalizeFacetArray(item.ageGroups, AGE_GROUPS),
      audiences: canonicalizeFacetArray(item.audiences, AUDIENCES),
      sido: item.sido || null,
      category: CATEGORIES.indexOf(item.category) !== -1 ? item.category : "etc",
      minPrice: typeof item.minPrice === "number" ? item.minPrice : null,
      isFree: item.isFree === true
    });
  }

  // free: isFree true or minPrice 0. paid-under-5000: 1-4999.
  // paid-5000s: 5000-9999. paid-10000-plus: >=10000. unknown: minPrice null.
  // Disjoint bands, never cumulative.
  function priceBandFor(item) {
    if (item.isFree === true || item.minPrice === 0) return "free";
    if (item.minPrice == null) return "unknown";
    if (item.minPrice < 5000) return "paid-under-5000";
    if (item.minPrice < 10000) return "paid-5000s";
    return "paid-10000-plus";
  }

  function regionKeyFor(item) {
    return item.sido || UNKNOWN_REGION_KEY;
  }

  function hasIntersection(selected, values) {
    if (!selected || selected.size === 0) return true;
    return values.some(value => selected.has(value));
  }

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  // Pure haversine great-circle distance in km — shared by app.js (distance
  // sort/badges/map default) and this file's distance filter, and directly
  // unit-tested here (boundary correctness at exactly 5/10/20km matters more
  // than anywhere else it's used).
  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function itemMatchesFilters(item, filters, opts) {
    const options = opts || {};
    if (options.todayKST && item.endDate && item.endDate < options.todayKST) return false;

    // A selected day is represented by dateStart alone; supplying dateEnd
    // turns it into an inclusive period. Events pass when any portion of
    // their own start/end period overlaps the selected day or period.
    const dateStart = filters.dateStart;
    if (dateStart) {
      const dateEnd = filters.dateEnd && filters.dateEnd >= dateStart ? filters.dateEnd : dateStart;
      if (!overlaps(item.startDate, item.endDate, dateStart, dateEnd)) return false;
    }

    const region = filters.region;
    if (region && region.size && !region.has(regionKeyFor(item))) return false;

    const category = filters.category;
    if (category && category.size && !category.has(item.category)) return false;

    const price = filters.price;
    if (price && price.size && !price.has(priceBandFor(item))) return false;

    if (!hasIntersection(filters.age, item.ageGroups)) return false;
    if (!hasIntersection(filters.audience, item.audiences)) return false;

    const distance = filters.distance;
    if (distance && distance.size) {
      const distanceKm = options.distanceById && options.distanceById.has(item.id) ? options.distanceById.get(item.id) : null;
      // Items without a computable distance (no coords, or no base point
      // available yet) cannot match an active distance filter — excluded,
      // never treated as "unconstrained".
      if (distanceKm == null) return false;
      const withinAnySelected = Array.from(distance).some(band => distanceKm <= DISTANCE_BAND_KM[band]);
      if (!withinAnySelected) return false;
    }

    if (filters.search) {
      const query = filters.search.trim().toLowerCase();
      if (query) {
        const haystack = `${item.title} ${item.place} ${item.target || ""}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
    }

    return true;
  }

  function filterItems(items, filters, opts) {
    return items.filter(item => itemMatchesFilters(item, filters, opts));
  }

  // distanceById: optional Map(id -> distanceKm), precomputed once per
  // geolocation/dataset instead of recomputed inside the comparator.
  function sortItems(items, sortKey, distanceById) {
    const sorted = items.slice();
    if (sortKey === "distance" && distanceById) {
      sorted.sort((a, b) => {
        const distA = distanceById.has(a.id) ? distanceById.get(a.id) : Infinity;
        const distB = distanceById.has(b.id) ? distanceById.get(b.id) : Infinity;
        if (distA !== distB) return distA - distB;
        return a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0;
      });
      return sorted;
    }
    sorted.sort((a, b) => {
      if (a.startDate !== b.startDate) return a.startDate < b.startDate ? -1 : 1;
      return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
    });
    return sorted;
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function monthRange(monthStr) {
    const [y, m] = monthStr.split("-").map(Number);
    const nextM = m === 12 ? 1 : m + 1;
    const nextY = m === 12 ? y + 1 : y;
    const lastDay = new Date(Date.UTC(nextY, nextM - 1, 0)).getUTCDate();
    return { from: `${monthStr}-01`, to: `${monthStr}-${pad2(lastDay)}` };
  }

  function overlaps(aStart, aEnd, bStart, bEnd) {
    if (!aStart || !bStart) return false;
    const start1 = aStart;
    const end1 = aEnd || aStart;
    const start2 = bStart;
    const end2 = bEnd || bStart;
    return start1 <= end2 && end1 >= start2;
  }

  function groupByMonth(items, window) {
    const w = window || {};
    if (!w.thisMonth || !w.nextMonth) return { thisMonthItems: items, nextMonthItems: [] };
    const thisRange = monthRange(w.thisMonth);
    const nextRange = monthRange(w.nextMonth);
    const thisMonthItems = [];
    const nextMonthItems = [];
    items.forEach(item => {
      if (overlaps(item.startDate, item.endDate, thisRange.from, thisRange.to)) {
        thisMonthItems.push(item);
      } else if (overlaps(item.startDate, item.endDate, nextRange.from, nextRange.to)) {
        nextMonthItems.push(item);
      }
    });
    return { thisMonthItems, nextMonthItems };
  }

  // Real page-based pagination over the combined filtered+sorted list
  // (replaces the old cumulative "load more" reveal). page is 1-indexed and
  // clamped into [1, totalPages] (totalPages is never less than 1, even for
  // an empty list, so page 1 of 1 is always a valid/stable state).
  function paginateByPage(items, page, pageSize) {
    const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
    const clampedPage = Math.min(Math.max(1, page), totalPages);
    const start = (clampedPage - 1) * pageSize;
    return {
      shown: items.slice(start, start + pageSize),
      currentPage: clampedPage,
      totalPages
    };
  }

  // Pure viewport-bounds membership test (replaces the old total-count
  // density gate — the map now always renders, just capped to whatever is
  // within the current pan/zoom, so this needs to be a per-item predicate
  // rather than a single count threshold). bounds = {north, south, east,
  // west} in plain degrees (the caller converts a Leaflet LatLngBounds to
  // this shape) — Korea-only usage, so no antimeridian wraparound handling.
  function itemWithinBounds(item, bounds) {
    if (!bounds || item.lat == null || item.lng == null) return false;
    return item.lat <= bounds.north && item.lat >= bounds.south && item.lng >= bounds.west && item.lng <= bounds.east;
  }

  function filterItemsWithinBounds(items, bounds) {
    return items.filter(item => itemWithinBounds(item, bounds));
  }

  return {
    AGE_GROUPS,
    AUDIENCES,
    CATEGORIES,
    PRICE_BANDS,
    DISTANCE_BANDS,
    DISTANCE_BAND_KM,
    UNKNOWN_REGION_KEY,
    normalizeItemFacets,
    canonicalizeFacetArray,
    priceBandFor,
    regionKeyFor,
    haversineKm,
    itemMatchesFilters,
    filterItems,
    sortItems,
    groupByMonth,
    overlaps,
    monthRange,
    paginateByPage,
    itemWithinBounds,
    filterItemsWithinBounds
  };
});
