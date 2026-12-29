import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const checkOnly = process.argv.slice(2).includes("--check");
const skillNames = [
  "dev_ship_change",
  "dev_apply_pr_review",
  "dev_apply_todoist_request",
  "dev_handle_renovate_pr",
  "dev_bundle_renovate_prs",
];
const generatedNotice =
  "<!-- このファイルは .agents/skills/ の共有正本から自動生成されます。直接編集せず pnpm agent-config:sync を実行してください。 -->";

function normalize(content) {
  return content.replace(/\r\n/g, "\n");
}

function assertSafePath(targetPath, label) {
  const absolute = resolve(targetPath);
  const relativePath = relative(projectRoot, absolute);
  if (
    relativePath === ".." ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    throw new Error(`${label} がリポジトリ外を指しています: ${absolute}`);
  }

  let current = absolute;
  while (true) {
    try {
      if (lstatSync(current).isSymbolicLink()) {
        throw new Error(
          `${label} にシンボリックリンクが含まれています: ${current}`,
        );
      }
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }

    if (current === projectRoot) break;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return absolute;
}

function listFiles(directory) {
  assertSafePath(directory, "列挙対象パス");
  if (!existsSync(directory)) return [];

  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const fullPath = join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(`列挙対象にシンボリックリンクが含まれています: ${fullPath}`);
      }
      return entry.isDirectory() ? listFiles(fullPath) : [fullPath];
    })
    .sort();
}

function renderGeneratedFile(sourcePath, content) {
  const normalized = normalize(content);
  if (!sourcePath.endsWith("SKILL.md")) return normalized;

  const frontmatterEnd = normalized.indexOf("\n---\n", 4);
  if (!normalized.startsWith("---\n") || frontmatterEnd < 0) {
    throw new Error(`${sourcePath} の YAML フロントマターを認識できません`);
  }

  const insertAt = frontmatterEnd + "\n---\n".length;
  return `${normalized.slice(0, insertAt)}${generatedNotice}\n${normalized.slice(insertAt)}`;
}

/**
 * `skills-lock.json`（`npx skills` が書く記録）に載っているサードパーティ Skill の名前を返す。
 * 配布元のファイルをそのまま置くもので、`.claude/skills/` への同期と差分検査の対象にしない。
 */
function readThirdPartySkillNames() {
  const lockPath = assertSafePath(
    resolve(projectRoot, "skills-lock.json"),
    "サードパーティ Skill の記録",
  );
  if (!existsSync(lockPath)) return [];

  const { skills } = JSON.parse(readFileSync(lockPath, "utf8"));
  if (skills === null || typeof skills !== "object" || Array.isArray(skills)) {
    throw new Error("skills-lock.json の skills を読み取れません");
  }
  return Object.keys(skills);
}

/**
 * `.agents/skills/` にあって、`skillNames` にも `skills-lock.json` にも載っていない Skill の名前を返す。
 * 同期・検査は登録名だけを辿るため、登録し忘れた正本は生成も差分検査もされないまま残る。
 * ドット始まりの項目とファイルは Skill ではないため数えない。
 */
function findUnregisteredSkillNames() {
  const sourceRoot = assertSafePath(
    resolve(projectRoot, ".agents", "skills"),
    "共有 Skill の正本の置き場",
  );
  if (!existsSync(sourceRoot)) return [];

  const knownNames = new Set([...skillNames, ...readThirdPartySkillNames()]);
  return readdirSync(sourceRoot, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith("."))
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => entry.name)
    .filter((name) => !knownNames.has(name))
    .sort();
}

const unregisteredSkillNames = findUnregisteredSkillNames();
if (unregisteredSkillNames.length > 0) {
  console.error(
    "skillNames にも skills-lock.json にも登録されていない Skill があります:",
  );
  for (const name of unregisteredSkillNames) {
    console.error(`- .agents/skills/${name}`);
  }
  console.error(
    "共有する Skill なら scripts/sync-agent-config.mjs の skillNames に加え、サードパーティの Skill なら npx skills で入れて skills-lock.json に記録し、どちらでもなければ .agents/skills/ から外してください。",
  );
  process.exit(1);
}

const differences = [];

for (const skillName of skillNames) {
  const sourceDirectory = assertSafePath(
    resolve(projectRoot, ".agents", "skills", skillName),
    "共有 Skill の正本ディレクトリ",
  );
  const targetDirectory = assertSafePath(
    resolve(projectRoot, ".claude", "skills", skillName),
    "共有 Skill の生成先ディレクトリ",
  );
  const sourceFiles = listFiles(sourceDirectory);

  if (sourceFiles.length === 0) {
    throw new Error(`共有 Skill の正本がありません: ${sourceDirectory}`);
  }

  const expectedRelativePaths = new Set(
    sourceFiles.map((sourcePath) => relative(sourceDirectory, sourcePath)),
  );

  for (const sourcePath of sourceFiles) {
    assertSafePath(sourcePath, "共有 Skill の正本ファイル");
    const relativePath = relative(sourceDirectory, sourcePath);
    const targetPath = assertSafePath(
      join(targetDirectory, relativePath),
      "共有 Skill の生成先ファイル",
    );
    const expected = renderGeneratedFile(
      sourcePath,
      readFileSync(sourcePath, "utf8"),
    );
    const actual = existsSync(targetPath)
      ? normalize(readFileSync(targetPath, "utf8"))
      : undefined;

    if (actual === expected) continue;

    differences.push(relative(projectRoot, targetPath));
    if (!checkOnly) {
      mkdirSync(dirname(targetPath), { recursive: true });
      writeFileSync(targetPath, expected, "utf8");
    }
  }

  for (const targetPath of listFiles(targetDirectory)) {
    assertSafePath(targetPath, "共有 Skill の生成先ファイル");
    const relativePath = relative(targetDirectory, targetPath);
    if (expectedRelativePaths.has(relativePath)) continue;

    differences.push(relative(projectRoot, targetPath));
    if (!checkOnly) rmSync(targetPath);
  }
}

if (checkOnly && differences.length > 0) {
  console.error("共有 Skill の生成物が正本と一致しません:");
  for (const path of differences) console.error(`- ${path}`);
  console.error("pnpm agent-config:sync を実行してください。");
  process.exit(1);
}

if (differences.length === 0) {
  console.log("共有 Skill の生成物は正本と一致しています。");
} else {
  console.log(`共有 Skill の生成物を ${differences.length} 件更新しました。`);
}
