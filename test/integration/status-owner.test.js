const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const windowService = require("../../spec/helpers/window-service");
describe("Deprecation Cop exact status payload ownership", () => {
  let main, hub, consumer, bars, providers, StatusBarView;
  const tiles = (bar) =>
    bar
      .getRightTiles()
      .filter((tile) => tile.getItem().element?.matches(".deprecation-cop-status"));
  const settle = async () => {
    await Promise.resolve();
    await Promise.resolve();
  };

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("status-bar");
    StatusBarView = lumine.packages.getActivePackage("status-bar").mainModule.statusBar.constructor;
    main = (await lumine.packages.activatePackage("deprecation-cop")).mainModule;
    hub = new lumine.packages.serviceHub.constructor();
    consumer = hub.consume("status-bar", "^2.0.0", (bar) => main.consumeStatusBar(bar));
    bars = [];
    providers = [];
  });

  afterEach(async () => {
    consumer.dispose();
    for (const provider of providers) provider.dispose();
    await lumine.packages.deactivatePackage("deprecation-cop");
    for (const bar of bars) bar.destroy();
  });

  function provide(bar) {
    if (!bar) {
      bar = new StatusBarView();
      bars.push(bar);
      globalThis.attachToDOM(bar.element);
    }
    const provider = hub.provide("status-bar", "2.0.0", windowService(bar));
    providers.push(provider);
    return { bar, provider };
  }

  it("shares a tile and tooltip until the final exact-payload lease ends", async () => {
    const first = provide(),
      second = provide(first.bar);
    await settle();
    assert.equal(tiles(first.bar).length, 1);
    const element = tiles(first.bar)[0].getItem().element;
    first.provider.dispose();
    assert.equal(tiles(first.bar).length, 1);
    assert.equal(lumine.tooltips.findTooltips(element).length, 1);
    second.provider.dispose();
    assert.ok(tiles(first.bar).length === 0);
    assert.deepEqual(lumine.tooltips.findTooltips(element), []);
  });

  it("keeps distinct payload tiles separate without disposing either borrowed bar", async (t) => {
    const first = provide(),
      second = provide();
    const firstDestroy = t.mock.method(first.bar, "destroy");
    const secondDestroy = t.mock.method(second.bar, "destroy");
    await settle();
    first.provider.dispose();
    assert.ok(tiles(first.bar).length === 0);
    assert.equal(tiles(second.bar).length, 1);
    assert.equal(firstDestroy.mock.callCount(), 0);
    assert.equal(secondDestroy.mock.callCount(), 0);
  });

  it("does not let an old lease remove a later activation's tile", async () => {
    const first = provide();
    await settle();
    await lumine.packages.deactivatePackage("deprecation-cop");
    main = (await lumine.packages.activatePackage("deprecation-cop")).mainModule;
    provide(first.bar);
    await settle();
    first.provider.dispose();
    assert.equal(tiles(first.bar).length, 1);
  });

  it("retires a tile allocated during package deactivation", async (t) => {
    const bar = new StatusBarView();
    bars.push(bar);
    const add = bar.addRightTile.bind(bar);
    t.mock.method(bar, "addRightTile", (options) => {
      const tile = add(options);
      main.deactivate();
      return tile;
    });
    provide(bar);
    await settle();
    assert.ok(tiles(bar).length === 0);
  });
});
