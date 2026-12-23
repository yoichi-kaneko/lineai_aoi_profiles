import { fileURLToPath } from "url";
import { defineConfig } from "vite";

const fromHere = (relativePath: string) => fileURLToPath(new URL(relativePath, import.meta.url));

const ASSETS_DIR = fromHere("../assets/blockout");

/** `pnpm viewer` で起動する、部屋と人形のデータの確認画面 */
export default defineConfig({
  plugins: [
    {
      // 確認画面の外にあるデータの追加・削除も、起動したまま反映する
      name: "watch-blockout-assets",
      configureServer(server) {
        server.watcher.add(ASSETS_DIR);
      },
    },
  ],
  server: {
    fs: {
      // 既定ではリポジトリ全体が配信の対象になり、tmp/ なども読めてしまうため絞る
      allow: [fromHere("."), fromHere("../src/blockout"), ASSETS_DIR],
    },
  },
});
