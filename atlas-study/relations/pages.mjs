// Only mount one page of each long list. Row formatters keep the original
// indices, including a region's noncontiguous islands and filtered members.
export function pager(size = 80) {
  const entries = [];
  function rows(items, render, selected = 0) {
    if (items.length <= size) return items.map(render).join("");
    const total = items.length;
    const renderPage = (start) => {
      const end = Math.min(total, start + size);
      const button = (target, label) =>
        '<button type="button" data-page="' + target + '">' + label + "</button>";
      return (
        items
          .slice(start, end)
          .map((v, i) => render(v, start + i))
          .join("") +
        '<div class="r-pages">' +
        (start > 0 ? button(start - size, "上一页") : "<span></span>") +
        '<span aria-live="polite">' +
        (start + 1) +
        "–" +
        end +
        " / " +
        total +
        "</span>" +
        (end < total ? button(end, "下一页") : "<span></span>") +
        "</div>"
      );
    };
    const id = entries.push(renderPage) - 1;
    return (
      '<div class="r-page" data-pages="' +
      id +
      '">' +
      renderPage(Math.floor(selected / size) * size) +
      "</div>"
    );
  }
  function turn(button) {
    const box = button.closest("[data-pages]");
    const render = entries[Number(box?.dataset.pages)];
    if (!render) return;
    box.innerHTML = render(Number(button.dataset.page));
    box.querySelector("button")?.focus({ preventScroll: true });
    box.scrollIntoView({ block: "start" });
  }
  return {
    rows,
    turn,
    reset() {
      entries.length = 0;
    },
  };
}
