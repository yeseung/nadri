(function (root, factory) {
  const api = factory(root && root.document);
  if (root) root.MICROREGALO_NADRI_DETAIL_CONTROLLER = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis, function (defaultDocument) {
  "use strict";

  function clearChildren(element) {
    while (element && element.firstChild) element.removeChild(element.firstChild);
  }

  function canUseDetailsFile(json, eventsMeta) {
    return Boolean(
      json && json.meta && eventsMeta
      && json.meta.schemaVersion === eventsMeta.schemaVersion
      && json.meta.generatedAt === eventsMeta.generatedAt
      && json.details && typeof json.details === "object"
    );
  }

  function createDetailController(options) {
    const document = options.document || defaultDocument;
    const window = options.window || globalThis.window;
    const history = options.history || window.history;
    const location = options.location || window.location;
    const navigator = options.navigator || window.navigator;
    const elements = options.elements;
    const dataLoader = options.dataLoader;
    const detailsUrl = options.detailsUrl;
    const presentation = options.presentation;
    const getText = options.getText;
    const getDataMeta = options.getDataMeta;
    const getItemById = options.getItemById;
    const getSources = options.getSources;
    const getInertRoot = options.getInertRoot || (() => document.querySelector(".nadri-page"));

    const state = {
      detailsFile: null,
      detailsFetchPromise: null,
      dataReady: false,
      pendingUrlSync: false,
      itemId: null,
      opener: null,
      historyEntryActive: false,
      generation: 0,
      statusTimer: null
    };

    function eventIdFromUrl() {
      return new URLSearchParams(location.search).get("event");
    }

    function urlWithEvent(itemId) {
      const url = new URL(location.href);
      url.searchParams.set("event", itemId);
      return url;
    }

    function urlWithoutEvent() {
      const url = new URL(location.href);
      url.searchParams.delete("event");
      return url;
    }

    function appendDetailRow(dl, label, value) {
      if (!value) return;
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      dl.appendChild(dt);
      dl.appendChild(dd);
    }

    function sourceDisplayName(sourceId) {
      const match = (getSources() || []).find(source => source.id === sourceId);
      return match ? match.name : sourceId;
    }

    function ensureDetailsLoaded() {
      if (state.detailsFile) return Promise.resolve(state.detailsFile);
      if (state.detailsFetchPromise) return state.detailsFetchPromise;
      state.detailsFetchPromise = dataLoader.fetchJsonPreferGz(detailsUrl)
        .then(json => {
          state.detailsFile = canUseDetailsFile(json, getDataMeta()) ? json.details : {};
          return state.detailsFile;
        })
        .catch(() => {
          state.detailsFile = {};
          return state.detailsFile;
        });
      return state.detailsFetchPromise;
    }

    function fillDetailExtras(container, item, detail, text) {
      clearChildren(container);
      if (presentation.isHttpUrl(detail && detail.imageUrl)) {
        const image = document.createElement("img");
        image.src = detail.imageUrl;
        image.alt = item.title;
        container.appendChild(image);
      }
      if (detail && detail.description) {
        const description = document.createElement("p");
        description.textContent = detail.description;
        container.appendChild(description);
      }
      const list = document.createElement("dl");
      appendDetailRow(list, text.detailTimeLabel, detail && detail.time);
      appendDetailRow(list, text.detailFeeLabel, detail && detail.fee);
      appendDetailRow(list, text.detailContactLabel, detail && detail.contact);
      if (list.children.length > 0) container.appendChild(list);
      if (!(detail && (detail.imageUrl || detail.description || detail.time || detail.fee || detail.contact))) {
        const none = document.createElement("p");
        none.className = "detail-loading";
        none.textContent = text.detailNoExtraInfoMessage;
        container.appendChild(none);
      }
    }

    function clearShareStatus(statusEl) {
      if (state.statusTimer) {
        window.clearTimeout(state.statusTimer);
        state.statusTimer = null;
      }
      clearChildren(statusEl);
      statusEl.hidden = true;
    }

    function showShareCopiedStatus(statusEl, text, generation) {
      clearShareStatus(statusEl);
      statusEl.hidden = false;
      statusEl.textContent = text.shareCopied;
      state.statusTimer = window.setTimeout(() => {
        state.statusTimer = null;
        if (generation !== state.generation || !statusEl.isConnected) return;
        clearShareStatus(statusEl);
      }, 2500);
    }

    function showShareFailedStatus(statusEl, text, shareUrl) {
      clearShareStatus(statusEl);
      statusEl.hidden = false;
      const label = document.createElement("span");
      label.id = "share-failed-label";
      label.textContent = text.shareFailed;
      statusEl.appendChild(label);
      const input = document.createElement("input");
      input.type = "text";
      input.className = "share-url-input";
      input.readOnly = true;
      input.value = shareUrl;
      input.setAttribute("aria-labelledby", "share-failed-label");
      statusEl.appendChild(input);
      input.focus();
      input.select();
    }

    async function share(item, placeText, periodText, statusEl, text) {
      const generation = state.generation;
      const stale = () => generation !== state.generation || !statusEl.isConnected;
      const shareUrl = location.href;
      const payload = { title: item.title, text: [item.title, placeText, periodText].filter(Boolean).join(" · "), url: shareUrl };
      if (typeof navigator.share === "function" && (typeof navigator.canShare !== "function" || navigator.canShare(payload))) {
        try {
          await navigator.share(payload);
          return;
        } catch (error) {
          if (error && error.name === "AbortError") return;
        }
        if (stale()) return;
      }
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        try {
          await navigator.clipboard.writeText(shareUrl);
          if (stale()) return;
          showShareCopiedStatus(statusEl, text, generation);
          return;
        } catch (error) {
          // A manual-copy field below is the reliable fallback.
        }
      }
      if (!stale()) showShareFailedStatus(statusEl, text, shareUrl);
    }

    function open(item, options) {
      const pushHistory = !options || options.pushHistory !== false;
      const text = getText();
      clearChildren(elements.body);
      const title = document.createElement("h3");
      title.id = "detail-title";
      title.textContent = item.title;
      elements.body.appendChild(title);
      elements.body.appendChild(presentation.buildEventMetaSummary(item, text, "detail-meta"));

      const placeText = presentation.formatItemPlace(item);
      const periodText = presentation.formatItemPeriod(item);
      const place = document.createElement("p");
      place.textContent = placeText;
      elements.body.appendChild(place);

      const list = document.createElement("dl");
      appendDetailRow(list, text.detailPeriodLabel, periodText);
      appendDetailRow(list, text.detailTargetLabel, item.target);
      appendDetailRow(list, text.detailAgeLabel, item.ageGroups.map(group => presentation.ageGroupLabel(text, group)).join(", "));
      appendDetailRow(list, text.detailAudienceLabel, item.audiences.map(audience => presentation.audienceLabel(text, audience)).join(", "));
      appendDetailRow(list, text.detailPlaceLabel, item.place);
      appendDetailRow(list, text.detailSourceLabel, sourceDisplayName(item.source));
      elements.body.appendChild(list);

      if (item.lat == null || item.lng == null) {
        const note = document.createElement("p");
        note.className = "item-disclaimer";
        note.textContent = text.noCoordsNote;
        elements.body.appendChild(note);
      }
      const extraSection = document.createElement("div");
      extraSection.className = "detail-extra";
      const loading = document.createElement("p");
      loading.className = "detail-loading";
      loading.textContent = text.detailLoadingMessage;
      extraSection.appendChild(loading);
      elements.body.appendChild(extraSection);

      const actions = document.createElement("div");
      actions.className = "detail-actions";
      const outbound = presentation.buildItemOutboundLink(item, text, "official-link-button");
      if (outbound) actions.appendChild(outbound);
      const status = document.createElement("div");
      status.className = "share-status";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      status.setAttribute("aria-atomic", "true");
      status.hidden = true;
      const shareButton = document.createElement("button");
      shareButton.type = "button";
      shareButton.className = "share-button";
      shareButton.textContent = text.shareButton;
      shareButton.addEventListener("click", () => share(item, placeText, periodText, status, text));
      actions.appendChild(shareButton);
      elements.body.appendChild(actions);
      elements.body.appendChild(status);
      const disclaimer = document.createElement("p");
      disclaimer.className = "item-disclaimer";
      disclaimer.textContent = text.itemDisclaimer;
      elements.body.appendChild(disclaimer);

      state.itemId = item.id;
      state.opener = document.activeElement;
      state.generation += 1;
      const generation = state.generation;
      elements.modal.hidden = false;
      getInertRoot()?.setAttribute("inert", "");
      elements.closeButton.focus();
      if (pushHistory) {
        if (!state.historyEntryActive) {
          history.pushState({ nadriDetail: true, eventId: item.id }, "", urlWithEvent(item.id));
          state.historyEntryActive = true;
        }
      } else {
        state.historyEntryActive = true;
      }
      ensureDetailsLoaded().then(details => {
        if (generation !== state.generation || !extraSection.isConnected) return;
        fillDetailExtras(extraSection, item, details[item.id], getText());
      });
    }

    function close(fromPopstate) {
      if (elements.modal.hidden) return;
      state.generation += 1;
      if (state.statusTimer) {
        window.clearTimeout(state.statusTimer);
        state.statusTimer = null;
      }
      elements.modal.hidden = true;
      clearChildren(elements.body);
      getInertRoot()?.removeAttribute("inert");
      if (state.opener && typeof state.opener.focus === "function") state.opener.focus();
      state.opener = null;
      state.itemId = null;
      if (state.historyEntryActive) {
        state.historyEntryActive = false;
        if (!fromPopstate) history.back();
      }
    }

    function syncToUrl() {
      const params = new URLSearchParams(location.search);
      if (!params.has("event")) {
        state.historyEntryActive = false;
        if (!elements.modal.hidden) close(true);
        return;
      }
      const eventId = params.get("event");
      const item = eventId ? getItemById(eventId) : null;
      if (!item) {
        state.historyEntryActive = false;
        if (!elements.modal.hidden) close(true);
        history.replaceState(history.state, "", urlWithoutEvent());
        return;
      }
      if (elements.modal.hidden || state.itemId !== item.id) open(item, { pushHistory: false });
      else state.historyEntryActive = true;
    }

    function onDataReady() {
      state.dataReady = true;
      if (state.pendingUrlSync) {
        state.pendingUrlSync = false;
        syncToUrl();
        return;
      }
      if (!new URLSearchParams(location.search).has("event")) return;
      const eventId = eventIdFromUrl();
      history.replaceState(history.state, "", urlWithoutEvent());
      const item = eventId ? getItemById(eventId) : null;
      if (item) open(item);
    }

    function focusTrap(event) {
      if (elements.modal.hidden || event.key !== "Tab") return;
      const panel = document.querySelector(".detail-modal-panel");
      if (!panel) return;
      const focusable = Array.from(panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    function bind() {
      elements.closeButton.addEventListener("click", () => close());
      elements.modal.addEventListener("click", event => {
        if (event.target.dataset && event.target.dataset.closeModal) close();
      });
      document.addEventListener("keydown", focusTrap);
      window.addEventListener("popstate", () => {
        if (!state.dataReady) {
          state.pendingUrlSync = true;
          return;
        }
        syncToUrl();
      });
    }

    return { bind, close, isOpen: () => !elements.modal.hidden, onDataReady, open };
  }

  return { canUseDetailsFile, createDetailController };
});
