// Writes latest.json, the file the installed PC apps read to learn about a new version.
// Run it after `npm run tauri build` with TAURI_SIGNING_PRIVATE_KEY set, then attach both
// files it names to the GitHub release (tag v<version>).
//   node release-manifest.mjs ["what's new"]
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = join(dirname(fileURLToPath(import.meta.url)), "src-tauri");
const { version } = JSON.parse(readFileSync(join(here, "tauri.conf.json"), "utf8"));
const name = `xyz.log_${version}_x64-setup.exe`;
const setup = join(here, "target/release/bundle/nsis", name);

const time = (f) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0;
if (!time(setup)) throw new Error(`Not built yet: ${setup}`);
// a signature left from an earlier build would make every update fail
if (time(`${setup}.sig`) < time(setup)) throw new Error("The installer isn't signed: build it with TAURI_SIGNING_PRIVATE_KEY set.");

const out = join(dirname(setup), "latest.json");
writeFileSync(out, JSON.stringify({
	version,
	notes: process.argv[2] ?? "",
	pub_date: new Date().toISOString(),
	platforms: {
		"windows-x86_64": {
			signature: readFileSync(`${setup}.sig`, "utf8").trim(),
			url: `https://github.com/simoliguori/xyz.log/releases/download/v${version}/${name}`,
		},
	},
}, null, "\t") + "\n");
console.log(`Attach to the release v${version}:\n  ${setup}\n  ${out}`);
