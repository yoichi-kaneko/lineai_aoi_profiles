import type { Triangle } from "../../src/blockout/mesh";
import type { Camera } from "../../src/blockout/renderer";
import { buildItems } from "../../src/blockout/scene";
import type { Character, Item, Library } from "../../src/blockout/schema";
import { orbit } from "./camera_control";
import { byId, draw, onDrag } from "./canvas";
import type { Tab } from "./room_tab";

const VIEW_SIZE = { width: 240, height: 300, supersample: 2 };
const FLOOR_COLOR = "#d3cec5";
const CHAIR_COLOR = "#b08a63";

const COLOR_LABELS: Record<string, string> = {
  body: "体",
  hand: "手",
  shoe: "靴",
  nose: "鼻（顔の向き）",
  wing: "翼",
  tail: "尾",
  beak: "くちばし（顔の向き）",
};

/** 人形を1体だけ置く。大きさと接地が分かるよう床板を敷き、座るポーズには椅子を足す */
function buildStage(id: string, character: Character, poseId: string): Triangle[] {
  const floor = character.kind === "bird" ? character.height * 2.2 : 1;
  const thickness = floor / 100;
  const items: Item[] = [
    { type: "box", at: [0, -thickness, 0], size: [floor, thickness, floor], color: FLOOR_COLOR, yaw: 0 },
    { type: "character", character: id, pose: poseId, at: [0, 0, 0], yaw: 0 },
  ];
  const pose = character.poses[poseId];
  if (pose.type === "chair") {
    items.push({ type: "chair", at: [0, 0, 0], seat: pose.seat, color: CHAIR_COLOR, yaw: 0 });
  }
  return buildItems(items, { [id]: character });
}

/** 全身が枠に収まるよう、大きさに合わせて引いた斜め前からのカメラ。人形どうしの縮尺はそろえない */
function initialCamera({ kind, height }: Character): Camera {
  // 鳥は、背の高さに対して翼と尾の張り出しが大きい
  const reach = kind === "bird" ? height * 2.4 : height;
  return {
    pos: [reach * 0.95, height * 0.46 + reach * 0.59, reach * 2.3],
    look: [0, height * 0.46, 0],
    fov: 30,
  };
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

function renderSwatches(character: Character): HTMLElement {
  const colors: [string, string][] = Object.entries(character.colors).map(([part, color]) => [
    COLOR_LABELS[part] ?? part,
    color,
  ]);
  if (character.kind === "humanoid" && character.hair.type === "ponytail") {
    colors.push(["ポニーテール", character.hair.color]);
  }
  return element(
    "ul",
    "swatches",
    ...colors.map(([label, color]) => {
      const chip = element("i", "");
      chip.style.background = color;
      return element("li", "", chip, `${label} ${color}`);
    }),
  );
}

export function createCharacterTab(): Tab {
  const container = byId("panel-characters", HTMLElement);
  /** データを書き換えても、回した向きを保つ */
  const cameras = new Map<string, Camera>();
  let redraws: (() => void)[] = [];
  let isVisible = false;

  const renderCard = (id: string, character: Character): HTMLElement => {
    const views = Object.entries(character.poses).map(([poseId, pose]) => {
      const canvas = document.createElement("canvas");
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `${character.label}（${pose.label}）`);
      return { canvas, label: `${pose.label}（${poseId}）`, triangles: buildStage(id, character, poseId) };
    });

    let request = 0;
    const redraw = (): void => {
      if (request) return;
      request = requestAnimationFrame(() => {
        request = 0;
        const camera = cameras.get(id) ?? initialCamera(character);
        for (const { canvas, triangles } of views) draw(canvas, triangles, camera, VIEW_SIZE);
      });
    };
    for (const { canvas } of views) {
      onDrag(canvas, (yaw, pitch) => {
        cameras.set(id, orbit(cameras.get(id) ?? initialCamera(character), yaw, pitch));
        redraw();
      });
    }
    redraws.push(redraw);

    return element(
      "article",
      "",
      element("h2", "", character.label),
      element("p", "muted", `${id}・高さ ${Math.round(character.height * 100)}cm`),
      element("p", "", `凡例: ${character.legend}`),
      renderSwatches(character),
      element(
        "div",
        "poses",
        ...views.map(({ canvas, label }) =>
          element("figure", "", canvas, element("figcaption", "", label)),
        ),
      ),
    );
  };

  return {
    setLibrary({ characters }: Library) {
      redraws = [];
      container.replaceChildren(
        element("p", "muted", "人形をドラッグすると、同じキャラクターの全ポーズが一緒に回ります。"),
        ...Object.entries(characters).map(([id, character]) => renderCard(id, character)),
      );
      if (isVisible) for (const redraw of redraws) redraw();
    },
    setVisible(visible) {
      isVisible = visible;
      if (visible) for (const redraw of redraws) redraw();
    },
  };
}
