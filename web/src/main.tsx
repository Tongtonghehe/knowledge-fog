import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Collection, initialRecords, type MapIndex } from "./Collection.tsx";
import { Evidence, type Selection } from "./Learning.tsx";
import { Sources } from "./Overlays.tsx";

type Globe = {
  index: () => MapIndex;
  locate: (id: string) => void;
  refresh: () => Promise<void>;
  guide: () => void;
  notify: (message: string) => void;
};

// The globe owns the camera and membership. The sheets own only their open
// state and the current records. Nothing from a transcript goes into history.
export function mountWorkspace(host: HTMLElement, globe: Globe) {
  const root = createRoot(host);
  let index: MapIndex | undefined;
  let list: ReturnType<typeof initialRecords> | undefined;
  let selected: Selection | undefined;
  let settings = false;
  let revision = 0;
  function clear() {
    list = selected = undefined;
    index = undefined;
    settings = false;
    flushSync(() => root.render(null));
  }
  function locate(id: string) {
    clear();
    globe.locate(id);
  }
  function choose(record: Selection) {
    selected = record;
    render();
  }
  function configure() {
    settings = true;
    render();
  }
  async function refresh() {
    await globe.refresh();
    index = undefined;
    revision++;
    render();
  }
  function changed(mapChanged: boolean, last: boolean) {
    if (last) selected = undefined;
    revision++;
    render();
    if (mapChanged)
      void refresh().catch(() => {
        globe.notify("已移除对应。地图未能更新，请在设置中刷新数据。");
      });
  }
  function render() {
    const entry = selected;
    if (!list && !entry) index = undefined;
    const visible = list || entry ? (index ??= globe.index()) : undefined;
    root.render(
      <>
        {list && visible && (
          <Collection
            index={visible}
            initial={list}
            revision={revision}
            choose={choose}
            locate={locate}
            close={clear}
            settings={configure}
          />
        )}
        {entry && visible && (
          <Evidence
            key={entry.id}
            selected={entry}
            placed={visible.places.has(entry.id)}
            fromList={!!list}
            locate={() => locate(entry.id)}
            changed={changed}
            close={() => {
              selected = undefined;
              render();
            }}
          />
        )}
        {settings && (
          <Sources
            close={() => {
              settings = false;
              render();
            }}
            refresh={refresh}
            guide={() => {
              settings = false;
              flushSync(render);
              globe.guide();
            }}
          />
        )}
      </>,
    );
  }

  window.addEventListener("pagehide", clear);
  return {
    clear,
    configure,
    choose,
    records(params = new URLSearchParams()) {
      index = globe.index();
      list = initialRecords(params, Boolean(index.visible));
      const id = params.get("node");
      selected = id ? { id } : undefined;
      render();
    },
  };
}
