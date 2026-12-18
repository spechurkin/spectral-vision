import {readFileSync, writeFileSync} from "node:fs";

const packagePath = new URL("../package.json", import.meta.url);
const manifestPath = new URL("../module.json", import.meta.url);
const {version} = JSON.parse(readFileSync(packagePath, "utf8"));
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

if (typeof version !== "string" || !version) {
    throw new Error("package.json must contain a version");
}

const download = manifest.download?.replaceAll("[version]", version);
if (manifest.version !== version || manifest.download !== download) {
    manifest.version = version;
    if (download !== undefined) manifest.download = download;
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}
