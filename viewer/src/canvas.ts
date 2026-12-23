import type { Triangle } from "../../src/blockout/mesh";
import { type Camera, type FrameSize, renderFrame } from "../../src/blockout/renderer";

/** ドラッグで回すときの、1px あたりの角度（度） */
const DRAG_DEGREES_PER_PIXEL = 0.35;

export function draw(
  canvas: HTMLCanvasElement,
  triangles: readonly Triangle[],
  camera: Camera,
  size: FrameSize,
): void {
  const frame = renderFrame(triangles, camera, size);
  if (canvas.width !== frame.width) canvas.width = frame.width;
  if (canvas.height !== frame.height) canvas.height = frame.height;
  canvas
    .getContext("2d")
    ?.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
}

/** ドラッグ量を、カメラを回す角度（度）にして渡す。ドラッグした向きへ物が動いて見える */
export function onDrag(
  canvas: HTMLCanvasElement,
  rotate: (yawDelta: number, pitchDelta: number) => void,
): void {
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    rotate(-event.movementX * DRAG_DEGREES_PER_PIXEL, event.movementY * DRAG_DEGREES_PER_PIXEL);
  });
}

/** 押している1つだけが選ばれた状態になる、ボタンの並びを作る */
export function renderChoices(
  container: HTMLElement,
  choices: { id: string; label: string }[],
  selectedId: string | undefined,
  select: (id: string) => void,
): void {
  container.replaceChildren(
    ...choices.map(({ id, label }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-pressed", String(id === selectedId));
      button.addEventListener("click", () => select(id));
      return button;
    }),
  );
}

export function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`画面の要素がありません: ${id}`);
  return element;
}
