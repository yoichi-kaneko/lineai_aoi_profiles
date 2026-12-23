import { byId } from "./canvas";
import { createCharacterTab } from "./character_tab";
import { loadLibrary } from "./data";
import { type Tab, createRoomTab } from "./room_tab";

const TAB_IDS = ["room", "characters"] as const;
type TabId = (typeof TAB_IDS)[number];

const tabs: Record<TabId, Tab> = { room: createRoomTab(), characters: createCharacterTab() };
const errorBox = byId("error", HTMLElement);
const tabButtons = document.querySelectorAll<HTMLButtonElement>("button[data-tab]");

function showTab(id: TabId): void {
  for (const button of tabButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.tab === id));
  }
  for (const tabId of TAB_IDS) {
    byId(`panel-${tabId}`, HTMLElement).hidden = tabId !== id;
    tabs[tabId].setVisible(tabId === id);
  }
}

/** 表示中のタブを URL に残し、再読み込みしても同じタブを開く */
function showTabFromUrl(): void {
  showTab(TAB_IDS.find((id) => `#${id}` === location.hash) ?? "room");
}

/** データに誤りがあれば、直前の表示を残したまま理由を出す */
function applyData(load: typeof loadLibrary): void {
  try {
    const library = load();
    for (const tabId of TAB_IDS) tabs[tabId].setLibrary(library);
    errorBox.hidden = true;
  } catch (error) {
    errorBox.textContent = `データを読み込めません。\n${error instanceof Error ? error.message : String(error)}`;
    errorBox.hidden = false;
  }
}

for (const button of tabButtons) {
  button.addEventListener("click", () => {
    location.hash = button.dataset.tab ?? "";
  });
}
window.addEventListener("hashchange", showTabFromUrl);

applyData(loadLibrary);
showTabFromUrl();

// データの JSON を書き換えたら、画面を開き直さずに反映する
import.meta.hot?.accept("./data", (module) => {
  if (module) applyData(module.loadLibrary as typeof loadLibrary);
});
