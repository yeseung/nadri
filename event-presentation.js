// Shared event presentation primitives for cards, map popups, and detail
// panels. Keeping data-derived DOM construction here means every view uses
// the same safe-link policy, labels, SVGs, and metadata affordances.
(function (root, factory) {
  const api = factory(root && root.document);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MICROREGALO_NADRI_EVENT_PRESENTATION = api;
})(typeof window !== "undefined" ? window : globalThis, function (document) {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const AGE_LABEL_KEY = { infant: "ageInfant", elementary: "ageElementary", teen: "ageTeen", adult: "ageAdult", unknown: "ageUnknown" };
  const AUDIENCE_LABEL_KEY = { child: "audienceChild", teen: "audienceTeen", adult: "audienceAdult", family: "audienceFamily", anyone: "audienceAnyone", unknown: "audienceUnknown" };
  const CATEGORY_LABEL_KEY = { exhibition: "categoryExhibition", education: "categoryEducation", performance: "categoryPerformance", festival: "categoryFestival", etc: "categoryEtc" };

  function formatDistance(km) {
    if (km < 1) return `${Math.round(km * 1000)}m`;
    return `${km.toFixed(1)}km`;
  }

  function formatItemPlace(item) {
    return [item.sido, item.gungu, item.place].filter(Boolean).join(" · ");
  }

  function formatItemPeriod(item) {
    return item.startDate === item.endDate ? item.startDate : `${item.startDate} ~ ${item.endDate}`;
  }

  // Only absolute http(s) URLs may ever be assigned to href/src — this blocks
  // javascript: (and any other scheme) injection from data-derived fields.
  function isHttpUrl(value) {
    if (typeof value !== "string" || !value) return false;
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch (error) {
      return false;
    }
  }

  // Nationwide public-data rows use this exact deterministic search URL only
  // when the municipality omitted a usable homepage. Keep the match narrow so
  // a genuine Naver-hosted reservation or official page is never mislabeled.
  function isNaverSearchFallbackUrl(value) {
    if (!isHttpUrl(value)) return false;
    try {
      const parsed = new URL(value);
      return parsed.hostname === "search.naver.com"
        && parsed.pathname === "/search.naver"
        && Boolean(parsed.searchParams.get("query"));
    } catch (error) {
      return false;
    }
  }

  function buildItemOutboundLink(item, text, viewClass) {
    if (!isHttpUrl(item.url)) return null;
    const isNaverSearch = isNaverSearchFallbackUrl(item.url);
    const link = document.createElement("a");
    link.className = [viewClass, isNaverSearch ? "naver-search-link" : ""].filter(Boolean).join(" ");
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = isNaverSearch ? text.naverSearchButton : text.officialLinkButton;
    return link;
  }

  // null minPrice renders as "unknown", never a bare "0원~".
  function formatPriceLabel(item, text) {
    if (item.isFree) return text.priceFreeLabel;
    if (typeof item.minPrice !== "number") return text.priceUnknownLabel;
    return text.priceFromTemplate.replace("{amount}", item.minPrice.toLocaleString());
  }

  function ageGroupLabel(text, group) {
    return text[AGE_LABEL_KEY[group]] || group;
  }

  function audienceLabel(text, audience) {
    return text[AUDIENCE_LABEL_KEY[audience]] || audience;
  }

  function categoryLabel(text, category) {
    return text[CATEGORY_LABEL_KEY[category]] || text.categoryEtc;
  }

  function appendSvgShape(svg, tagName, attributes) {
    const shape = document.createElementNS(SVG_NS, tagName);
    Object.entries(attributes).forEach(([name, value]) => shape.setAttribute(name, value));
    svg.appendChild(shape);
  }

  // Compact, language-independent card metadata icons. The parent supplies
  // the localized accessible label; the SVG itself is decorative only.
  function createEventMetaSvg(iconName) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.classList.add("event-meta-svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");

    if (iconName === "exhibition") {
      appendSvgShape(svg, "rect", { x: "3.5", y: "4", width: "17", height: "16", rx: "2" });
      appendSvgShape(svg, "circle", { cx: "9", cy: "9.5", r: "1.2" });
      appendSvgShape(svg, "path", { d: "M5.5 17l4.4-4.2 2.7 2.5 2.1-3 3.8 4.7" });
    } else if (iconName === "education") {
      appendSvgShape(svg, "path", { d: "M4.5 5.5c2.8-.9 5.2-.3 7.5 1.5v12c-2.3-1.8-4.7-2.4-7.5-1.5z" });
      appendSvgShape(svg, "path", { d: "M19.5 5.5c-2.8-.9-5.2-.3-7.5 1.5v12c2.3-1.8 4.7-2.4 7.5-1.5z" });
    } else if (iconName === "performance") {
      appendSvgShape(svg, "path", { d: "M5 4.5h14v15H5z" });
      appendSvgShape(svg, "path", { d: "M10 9l5 3-5 3z" });
    } else if (iconName === "festival") {
      appendSvgShape(svg, "path", { d: "M3.5 6.5h17" });
      appendSvgShape(svg, "path", { d: "M4.8 6.5h3.8l-1.9 6.8zM10.1 6.5h3.8l-1.9 6.8zM15.4 6.5h3.8l-1.9 6.8z" });
    } else if (iconName === "audience") {
      appendSvgShape(svg, "circle", { cx: "12", cy: "7.3", r: "3" });
      appendSvgShape(svg, "path", { d: "M5.8 20c.45-4.15 2.55-6.55 6.2-6.55S17.75 15.85 18.2 20" });
    } else if (iconName === "paid") {
      // Wikimedia's public-domain Won_sign.svg is a filled 258×200 glyph,
      // not a pair of crossed outline strokes. Keep its native proportion.
      svg.setAttribute("viewBox", "0 0 258 200");
      svg.setAttribute("fill", "currentColor");
      svg.setAttribute("stroke", "none");
      appendSvgShape(svg, "path", { d: "m 257.43528,127.42154 -34.92497,0 -20.191,72.57846 -25.37523,0 -20.191,-72.57846 -56.07098,0 L 80.2183,200 53.206064,200 33.833569,127.42154 0,127.42154 l 0,-18.55389 29.058646,0 -5.320529,-20.0546 -23.738117,0 0,-18.4175 18.826695,0 L 0,0 l 27.148735,0 16.23468,70.39555 49.658855,0 L 113.23336,0 l 31.78716,0 19.9181,70.39555 48.29474,0 L 230.55935,0 l 26.87593,0 -19.64529,70.39555 19.64529,0 0,18.4175 -24.42022,0 -5.59343,20.0546 30.01365,0 0,18.55389 z M 140.9277,70.39555 Q 130.15005,31.24146 128.51304,24.28372 126.19373,36.28918 115.96178,70.39555 l 24.96592,0 z m 68.07644,18.4175 -38.47209,0 5.59353,20.0546 27.83084,0 5.04772,-20.0546 z m -57.29878,20.0546 -5.59343,-20.0546 -34.92498,0 -5.45702,20.0546 45.97543,0 z m -63.574321,-20.0546 -40.245601,0 4.638425,20.0546 30.01365,0 5.593526,-20.0546 z m 111.732561,38.60849 -19.3724,0 q 6.82124,31.37786 8.73124,44.61122 l 10.64116,-44.61122 z m -122.373813,0 -21.009507,0 q 7.366939,31.37786 9.82265,44.61122 4.774826,-20.3274 11.186857,-44.61122 z" });
    } else {
      appendSvgShape(svg, "circle", { cx: "12", cy: "12", r: "8" });
      appendSvgShape(svg, "path", { d: "M9.7 9.3a2.45 2.45 0 1 1 3.95 1.92c-.98.78-1.65 1.3-1.65 2.7" });
      appendSvgShape(svg, "path", { d: "M12 17.1h.01" });
    }
    return svg;
  }

  function appendMetaTooltip(control, label) {
    const tooltip = document.createElement("span");
    tooltip.className = "event-meta-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.textContent = label;
    control.appendChild(tooltip);
    control.addEventListener("click", event => {
      event.stopPropagation();
      const summary = control.closest(".event-meta-summary");
      if (summary) {
        summary.querySelectorAll(".event-meta-control.is-explained").forEach(other => {
          if (other !== control) other.classList.remove("is-explained");
        });
      }
      control.classList.toggle("is-explained");
    });
  }

  function buildCategoryMeta(item, text) {
    const label = categoryLabel(text, item.category);
    const meta = document.createElement("button");
    meta.type = "button";
    meta.className = `event-meta-icon event-meta-control category-icon-${item.category}`;
    meta.setAttribute("aria-label", label);
    meta.setAttribute("title", label);
    meta.appendChild(createEventMetaSvg(item.category));
    appendMetaTooltip(meta, label);
    return meta;
  }

  function buildPriceMeta(item, text) {
    const label = formatPriceLabel(item, text);
    const kind = item.isFree ? "free" : (typeof item.minPrice === "number" ? "paid" : "unknown");
    const meta = document.createElement("button");
    meta.type = "button";
    meta.className = `event-price-meta event-meta-control event-price-meta-${kind}`;
    meta.setAttribute("aria-label", label);
    meta.setAttribute("title", label);
    if (kind === "free") {
      const free = document.createElement("span");
      free.className = "event-price-free-label";
      free.textContent = "FREE";
      meta.appendChild(free);
    } else {
      meta.appendChild(createEventMetaSvg(kind));
    }
    if (kind === "paid") {
      const amount = document.createElement("span");
      amount.className = "event-price-value";
      amount.textContent = item.minPrice.toLocaleString();
      meta.appendChild(amount);
    }
    appendMetaTooltip(meta, label);
    return meta;
  }

  function buildAudienceMeta(item, text) {
    // Unknown audience data stays out of the compact summary. Full details
    // retain the raw value, while a missing icon avoids a misleading label.
    const audiences = (item.audiences || []).filter(audience => audience !== "unknown");
    if (!audiences.length) return null;
    const label = audiences.map(audience => audienceLabel(text, audience)).join(", ");
    const meta = document.createElement("button");
    meta.type = "button";
    meta.className = "event-audience-meta event-meta-control";
    meta.setAttribute("aria-label", label);
    meta.setAttribute("title", label);
    meta.appendChild(createEventMetaSvg("audience"));
    appendMetaTooltip(meta, label);
    return meta;
  }

  // One compact metadata strip is shared by list cards, map popups, and
  // detail panels. Keeping the three affordances here prevents drift.
  function buildEventMetaSummary(item, text, viewClass) {
    const summary = document.createElement("div");
    summary.className = `event-meta-summary ${viewClass}`;
    summary.appendChild(buildCategoryMeta(item, text));
    summary.appendChild(buildPriceMeta(item, text));
    const audienceMeta = buildAudienceMeta(item, text);
    if (audienceMeta) summary.appendChild(audienceMeta);
    return summary;
  }

  return {
    formatDistance,
    formatItemPlace,
    formatItemPeriod,
    isHttpUrl,
    isNaverSearchFallbackUrl,
    buildItemOutboundLink,
    formatPriceLabel,
    ageGroupLabel,
    audienceLabel,
    categoryLabel,
    createEventMetaSvg,
    buildEventMetaSummary
  };
});
