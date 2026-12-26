const { saveDeprecations } = require("../../spec/helpers/deprecations");
let resetDeprecations;
const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const Grim = require("@lumine-code/grim");

describe("Deprecation Cop rendered group header clicks", () => {
  let view, group, header;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      if (!(typeof lumine.shell[method]?.mock?.callCount === "function"))
        t.mock.method(lumine.shell, method, async () => {});
    if (!(typeof lumine.application.openWindow?.mock?.callCount === "function"))
      t.mock.method(lumine.application, "openWindow", async () => {});
    t.mock.method(
      window,
      "fetch",
      ((value) => () => {
        return Promise.reject(value);
      })(new Error("No network in this fixture")),
    );
    resetDeprecations = saveDeprecations(Grim);
    Grim.clearDeprecations();
    if (lumine.packages.isPackageLoaded("deprecation-cop"))
      await lumine.packages.unloadPackage("deprecation-cop");
    await lumine.packages.activatePackage("deprecation-cop");
    Grim.deprecate("Owned clickable deprecation", { packageName: "deprecation-cop" });
    globalThis.attachToDOM(lumine.workspace.getElement());
    lumine.commands.dispatch(lumine.workspace.getElement(), "deprecation-cop:view");
    await conditionPromise(() => {
      view = lumine.workspace.getActivePaneItem();
      return view?.getURI?.() === "lumine://deprecation-cop";
    });
    group = view.element.querySelector(".deprecation.list-nested-item");
    header = group.querySelector(".deprecation-info");
    assert.equal(group.classList.contains("collapsed"), true);
    assert.equal(group.querySelector(".deprecation-detail"), null);
  });

  afterEach(async () => {
    if (lumine.packages.isPackageLoaded("deprecation-cop"))
      await lumine.packages.unloadPackage("deprecation-cop");
    resetDeprecations();
    view = group = header = null;
  });

  for (const [label, selector] of [
    ["package name", ".text-highlight"],
    ["count", "span:last-child"],
  ])
    it(`expands and collapses the actual group when its ${label} is clicked`, () => {
      header.querySelector(selector).click();
      assert.equal(group.classList.contains("collapsed"), false);
      assert.ok(group.querySelector(".deprecation-detail").offsetHeight > 0);
      header.querySelector(selector).click();
      assert.equal(group.classList.contains("collapsed"), true);
      assert.equal(group.querySelector(".deprecation-detail"), null);
    });

  it("keeps ordinary direct header clicks working", () => {
    header.click();
    assert.equal(group.classList.contains("collapsed"), false);
    assert.ok(group.querySelector(".deprecation-detail").offsetHeight > 0);
    header.click();
    assert.equal(group.classList.contains("collapsed"), true);
  });
});
