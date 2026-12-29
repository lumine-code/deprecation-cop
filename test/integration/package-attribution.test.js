const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

describe("Deprecation Cop live package attribution", () => {
  let view, directory, packageName;
  const stackFor = (fileName) => [{}, { fileName }];

  beforeEach(async () => {
    const main = (await lumine.packages.activatePackage("deprecation-cop")).mainModule;
    view = main.deserializeDeprecationCopView({ uri: "lumine://deprecation-cop" });
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "deprecation-cop-attribution-"));
    packageName = "deprecation-cop-attribution-fixture";
    await fs.writeFile(
      path.join(directory, "package.json"),
      JSON.stringify({ name: packageName, version: "1.0.0", engines: { lumine: "^1.0.0" } }),
    );
  });

  afterEach(async () => {
    await view.destroy();
    if (lumine.packages.getLoadedPackage(packageName)) {
      await lumine.packages.unloadPackage(packageName);
    }
    const target = path.resolve(directory);
    if (
      path.dirname(target) !== path.resolve(os.tmpdir()) ||
      !path.basename(target).startsWith("deprecation-cop-attribution-")
    ) {
      throw new Error("Unsafe attribution fixture cleanup");
    }
    await fs.rm(target, { recursive: true, force: true });
  });

  it("attributes files beginning with two dots to their real owning package", async () => {
    await lumine.packages.loadPackage(directory);
    assert.equal(view.getPackageName(stackFor(path.join(directory, "..config.js"))), packageName);
    assert.notEqual(
      view.getPackageName(stackFor(path.join(directory, "..", "outside.js"))),
      packageName,
    );
  });

  it("refreshes the path cache when a package is loaded or unloaded", async () => {
    const stack = stackFor(path.join(directory, "lib", "main.js"));
    assert.equal(view.getPackageName(stack), null);
    await lumine.packages.loadPackage(directory);
    assert.equal(view.getPackageName(stack), packageName);
    await lumine.packages.unloadPackage(packageName);
    assert.equal(view.getPackageName(stack), null);
  });

  it("resolves linked roots once and keeps missing package paths usable", async (t) => {
    const sync = require("node:fs");
    const root = path.join(directory, "packages");
    const linked = path.join(root, "linked");
    const missing = path.join(root, "removed");
    const source = path.join(directory, "checkout");
    await fs.mkdir(root);
    await fs.mkdir(source);
    await fs.symlink(source, linked, process.platform === "win32" ? "junction" : "dir");
    const realSource = await fs.realpath(source);
    t.mock.method(lumine.packages, "getPackageDirPaths", () => [root]);
    t.mock.method(lumine.packages, "getLoadedPackages", () => [
      { name: "linked", path: linked },
      { name: "removed", path: missing },
    ]);
    const resolve = t.mock.method(sync.realpathSync, "native");
    const lookups = () =>
      resolve.mock.calls
        .map((call) => call.arguments[0])
        .filter((entry) => entry === linked || entry === missing);
    assert.equal(view.getPackageName(stackFor(path.join(root, "node_modules", "index.js"))), null);
    assert.deepEqual(lookups(), []);
    for (const name of ["first.js", "second.js"]) {
      assert.equal(view.getPackageName(stackFor(path.join(realSource, name))), "linked");
      assert.equal(view.getPackageName(stackFor(path.join(missing, name))), "removed");
    }
    assert.deepEqual(lookups(), [linked, missing]);
  });

  it("attributes encoded file URLs and skips library and non-file frames", (t) => {
    const { pathToFileURL } = require("node:url");
    const packagePath = path.join(directory, "tools #1");
    const owned = pathToFileURL(path.join(packagePath, "lib", "report.js")).href;
    const nested = pathToFileURL(path.join(packagePath, "node_modules", "dep", "main.js")).href;
    t.mock.method(lumine.packages, "getLoadedPackages", () => [
      { name: "tools", path: packagePath },
    ]);
    assert.equal(view.getPackageName(stackFor(nested)), null);
    assert.equal(view.getPackageName(stackFor(owned)), "tools");
    assert.equal(
      view.getPackageName([{}, { fileName: "file://%zz" }, { fileName: owned }]),
      "tools",
    );
  });
});
