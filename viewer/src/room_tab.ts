import type { Triangle } from "../../src/blockout/mesh";
import {
  type Camera,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  type FrameSize,
  SUPERSAMPLE,
} from "../../src/blockout/renderer";
import { buildRooms } from "../../src/blockout/scene";
import { type Library, findById } from "../../src/blockout/schema";
import {
  dolly,
  isUsableCamera,
  move,
  orbit,
  roundCamera,
  toCameraJson,
} from "./camera_control";
import { byId, draw, onDrag, renderChoices } from "./canvas";

/** 操作中は粗く描き、手が止まってから本番と同じ品質で描き直す */
const DRAFT_SIZE = { width: FRAME_WIDTH / 2, height: FRAME_HEIGHT / 2 };
const FINAL_SIZE = { width: FRAME_WIDTH, height: FRAME_HEIGHT, supersample: SUPERSAMPLE };
const SETTLE_MS = 180;
/** 十字キーで動く速さ（m/秒） */
const MOVE_SPEED = 1.8;
/** 十字キーを1回押したときに、まず動く距離（m） */
const TAP_DISTANCE = 0.05;
const MOVE_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

export interface Tab {
  setLibrary(library: Library): void;
  setVisible(visible: boolean): void;
}

export function createRoomTab(): Tab {
  const canvas = byId("room-view", HTMLCanvasElement);
  const roomList = byId("room-list", HTMLElement);
  const cameraList = byId("camera-list", HTMLElement);
  const fovInput = byId("fov", HTMLInputElement);
  const fovValue = byId("fov-value", HTMLOutputElement);
  const cameraJson = byId("camera-json", HTMLElement);
  const copyButton = byId("copy-camera", HTMLButtonElement);
  const copyStatus = byId("copy-status", HTMLElement);

  let rooms: Library["rooms"] = {};
  /** 部屋ごとの三角形 */
  let meshes: Record<string, Triangle[]> = {};
  let roomId: string | undefined;
  /** 名前付きカメラから動かしていない間だけ、その名前を持つ */
  let cameraId: string | undefined;
  let camera: Camera | undefined;
  let isVisible = false;

  const drawRoom = (size: FrameSize): void => {
    if (!isVisible || !camera || roomId === undefined) return;
    draw(canvas, meshes[roomId], roundCamera(camera), size);
  };
  let draftRequest = 0;
  let finalTimer = 0;
  const requestDraw = (): void => {
    if (!isVisible) return;
    clearTimeout(finalTimer);
    finalTimer = window.setTimeout(() => {
      // ブラウザの裏にいる間に保留された粗い描画が、後から上書きしないようにする
      cancelAnimationFrame(draftRequest);
      draftRequest = 0;
      drawRoom(FINAL_SIZE);
    }, SETTLE_MS);
    if (draftRequest) return;
    draftRequest = requestAnimationFrame(() => {
      draftRequest = 0;
      drawRoom(DRAFT_SIZE);
    });
  };

  const setCamera = (next: Camera, id?: string): void => {
    if (id !== cameraId || !cameraList.hasChildNodes()) {
      cameraId = id;
      renderCameraList();
    }
    camera = next;
    fovInput.value = String(next.fov);
    fovValue.textContent = `${next.fov}°`;
    cameraJson.textContent = toCameraJson(next);
    copyStatus.textContent = "";
    requestDraw();
  };

  const selectCamera = (id: string): void => {
    const named = roomId === undefined ? undefined : findById(rooms[roomId].cameras, id);
    if (named) setCamera({ pos: named.pos, look: named.look, fov: named.fov }, id);
  };

  const renderCameraList = (): void => {
    const cameras = roomId === undefined ? {} : rooms[roomId].cameras;
    const choices = Object.entries(cameras).map(([id, { label }]) => ({ id, label }));
    renderChoices(cameraList, choices, cameraId, selectCamera);
  };

  const selectRoom = (id: string): void => {
    roomId = id;
    const choices = Object.entries(rooms).map(([key, { label }]) => ({ id: key, label }));
    renderChoices(roomList, choices, id, (next) => {
      selectRoom(next);
      selectCamera(Object.keys(rooms[next].cameras)[0]);
    });
    renderCameraList();
  };

  /** 部屋のデータが1つも無いときに、前の部屋の表示を残さない */
  const clearRoom = (): void => {
    roomId = undefined;
    cameraId = undefined;
    camera = undefined;
    roomList.replaceChildren("部屋のデータがありません");
    cameraList.replaceChildren();
    cameraJson.textContent = "";
    copyStatus.textContent = "";
    fovValue.textContent = "";
    fovInput.disabled = copyButton.disabled = true;
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
  };

  /** カメラを動かす。CLI が受け付けない位置になる操作は、無かったことにする */
  const change = (update: (current: Camera) => Camera): void => {
    if (!camera) return;
    const next = update(camera);
    if (isUsableCamera(next)) setCamera(next);
  };

  onDrag(canvas, (yaw, pitch) => change((current) => orbit(current, yaw, pitch)));
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      // 行単位で届く環境でも、同じくらいの効きにする
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * 30;
      change((current) => dolly(current, Math.exp(pixels * 0.0015)));
    },
    { passive: false },
  );
  fovInput.addEventListener("input", () =>
    change((current) => ({ ...current, fov: Number(fovInput.value) })),
  );
  // 画角を決めたあと、十字キーが画角ではなく移動に効くようにする
  fovInput.addEventListener("pointerup", () => fovInput.blur());

  const pressed = new Set<string>();
  let isRising = false;
  let lastStep = 0;
  const moveByKeys = (keys: ReadonlySet<string>, distance: number): void => {
    const axis = (plus: string, minus: string): number =>
      (Number(keys.has(plus)) - Number(keys.has(minus))) * distance;
    const vertical = axis("ArrowUp", "ArrowDown");
    const sideways = axis("ArrowRight", "ArrowLeft");
    change((current) => move(current, sideways, isRising ? vertical : 0, isRising ? 0 : vertical));
  };
  const step = (now: number): void => {
    if (pressed.size === 0 || !isVisible) {
      pressed.clear();
      return;
    }
    // タブの裏にいた間の分までまとめて動かないよう、1回の時間に上限を置く
    moveByKeys(pressed, (MOVE_SPEED * Math.min(Math.max(now - lastStep, 0), 100)) / 1000);
    lastStep = now;
    requestAnimationFrame(step);
  };
  document.addEventListener("keydown", (event) => {
    isRising = event.shiftKey;
    if (!isVisible || !MOVE_KEYS.includes(event.key) || event.target === fovInput) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (event.repeat || pressed.has(event.key)) return;
    // 次のコマより早く離しても動くよう、押した時点で一定の距離を進める
    moveByKeys(new Set([event.key]), TAP_DISTANCE);
    if (pressed.size === 0) {
      lastStep = performance.now();
      requestAnimationFrame(step);
    }
    pressed.add(event.key);
  });
  document.addEventListener("keyup", (event) => {
    isRising = event.shiftKey;
    pressed.delete(event.key);
  });
  window.addEventListener("blur", () => pressed.clear());

  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(cameraJson.textContent ?? "");
      copyStatus.textContent = "コピーしました";
    } catch {
      // クリップボードを使えないブラウザでは、文字を選んだ状態にして手でコピーしてもらう
      getSelection()?.selectAllChildren(cameraJson);
      copyStatus.textContent = "選択しました。Ctrl（⌘）+ C でコピーしてください";
    }
  });

  return {
    setLibrary(next) {
      // 選んでいない部屋の誤りもここで見つける。失敗したら、直前の表示を保つ
      meshes = buildRooms(next);
      rooms = next.rooms;
      const kept = roomId !== undefined && findById(rooms, roomId) !== undefined;
      const id = kept ? roomId : Object.keys(rooms)[0];
      if (id === undefined) {
        clearRoom();
        return;
      }
      fovInput.disabled = copyButton.disabled = false;
      selectRoom(id);
      // データを書き換えただけなら、見ていた位置を保つ
      if (kept && cameraId !== undefined && findById(rooms[id].cameras, cameraId)) {
        selectCamera(cameraId);
      } else if (kept && camera) setCamera(camera);
      else selectCamera(Object.keys(rooms[id].cameras)[0]);
    },
    setVisible(visible) {
      isVisible = visible;
      requestDraw();
    },
  };
}
