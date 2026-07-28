(function (root, factory) {
  const api = factory(root && root.document);
  if (root) root.MICROREGALO_NADRI_LIST_CONTROLLER = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis, function (defaultDocument) {
  "use strict";

  function clearChildren(element) {
    while (element && element.firstChild) element.removeChild(element.firstChild);
  }

  function buildMonthEntries(FE, items, dataMeta, sortItems) {
    const groups = FE.groupByMonth(items, (dataMeta && dataMeta.window) || {});
    return sortItems(groups.thisMonthItems).map(item => ({ item, monthKey: "thisMonth" }))
      .concat(sortItems(groups.nextMonthItems).map(item => ({ item, monthKey: "nextMonth" })));
  }

  function createListController(options) {
    const document = options.document || defaultDocument;
    const elements = options.elements;
    const FE = options.FE;
    const pageSize = options.pageSize;
    const getText = options.getText;
    const getData = options.getData;
    const getLoadError = options.getLoadError;
    const getFilteredItems = options.getFilteredItems;
    const sortItems = options.sortItems;
    const getUserLocation = options.getUserLocation;
    const getDistanceById = options.getDistanceById;
    const presentation = options.presentation;
    const onOpenDetail = options.onOpenDetail;
    let currentPage = 1;

    function buildCard(item) {
      const text = getText();
      const card = document.createElement("article");
      card.className = "event-card";
      const top = presentation.buildEventMetaSummary(item, text, "event-card-top");
      const distanceKm = getUserLocation() && getDistanceById()?.get(item.id);
      if (distanceKm != null) {
        const distance = document.createElement("span");
        distance.className = "event-card-distance";
        distance.textContent = presentation.formatDistance(distanceKm);
        top.appendChild(distance);
      }
      card.appendChild(top);
      const title = document.createElement("h3");
      title.textContent = item.title;
      card.appendChild(title);
      const place = document.createElement("p");
      place.textContent = presentation.formatItemPlace(item);
      card.appendChild(place);
      const period = document.createElement("p");
      period.textContent = presentation.formatItemPeriod(item);
      card.appendChild(period);
      const detail = document.createElement("button");
      detail.type = "button";
      detail.className = "event-card-button";
      detail.textContent = text.detailButtonLabel;
      detail.addEventListener("click", () => onOpenDetail(item));
      card.appendChild(detail);
      return card;
    }

    function getEntries() {
      const filtered = getFilteredItems();
      const data = getData();
      return buildMonthEntries(FE, filtered, data && data.meta, sortItems);
    }

    function renderMonthGroup(group, list, items) {
      clearChildren(list);
      const fragment = document.createDocumentFragment();
      items.forEach(item => fragment.appendChild(buildCard(item)));
      list.appendChild(fragment);
      group.hidden = items.length === 0;
    }

    function renderLoading(text) {
      clearChildren(elements.thisMonthList);
      clearChildren(elements.nextMonthList);
      elements.thisMonthGroup.hidden = true;
      elements.nextMonthGroup.hidden = true;
      elements.emptyMessage.hidden = true;
      elements.loadErrorMessage.hidden = true;
      elements.loadingMessage.hidden = false;
      elements.loadingMessage.textContent = text.loadingMessage;
      elements.listPagination.hidden = true;
    }

    function render() {
      const text = getText();
      if (getData() === null) {
        renderLoading(text);
        return;
      }
      elements.loadingMessage.hidden = true;
      const entries = getEntries();
      const page = FE.paginateByPage(entries, currentPage, pageSize);
      currentPage = page.currentPage;
      renderMonthGroup(elements.thisMonthGroup, elements.thisMonthList, page.shown.filter(entry => entry.monthKey === "thisMonth").map(entry => entry.item));
      renderMonthGroup(elements.nextMonthGroup, elements.nextMonthList, page.shown.filter(entry => entry.monthKey === "nextMonth").map(entry => entry.item));
      const isEmpty = entries.length === 0;
      elements.emptyMessage.hidden = !isEmpty || getLoadError();
      elements.emptyMessage.textContent = text.emptyListMessage;
      elements.loadErrorMessage.hidden = !getLoadError();
      elements.loadErrorMessage.textContent = text.loadErrorMessage;
      elements.listPagination.hidden = isEmpty;
      elements.listPagePrev.disabled = page.currentPage <= 1;
      elements.listPageNext.disabled = page.currentPage >= page.totalPages;
      elements.listPageIndicator.textContent = text.paginationIndicatorTemplate
        .replace("{current}", String(page.currentPage))
        .replace("{total}", String(page.totalPages));
    }

    function goToPage(page) {
      currentPage = page;
      render();
      elements.listPageIndicator.focus();
    }

    return {
      bind() {
        elements.listPagePrev.addEventListener("click", () => goToPage(currentPage - 1));
        elements.listPageNext.addEventListener("click", () => goToPage(currentPage + 1));
      },
      render,
      resetPage() { currentPage = 1; }
    };
  }

  return { buildMonthEntries, createListController };
});
