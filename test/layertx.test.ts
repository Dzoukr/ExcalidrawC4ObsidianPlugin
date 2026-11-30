import { test } from "node:test";
import assert from "node:assert/strict";
import { LayerTx, readStore } from "../src/layertx.ts";
import { SceneTx } from "../src/excalidraw.ts";
import type { El, ExcalidrawAutomate, ExcalidrawView } from "../src/excalidraw.ts";
import { CONTEXT, KEY } from "../src/model.ts";
import { arrow, base, box } from "./fixtures.ts";

// System context on the canvas: user → shop. The shop's containers kept in the store.
const context = [
  box("user", { kind: "person", id: "u" }, { version: 3 }),
  box("shop", { kind: "system", id: "s" }, { x: 300, version: 3 }),
  { ...arrow("a1", "user", "shop"), version: 3 },
];
const shop = [
  box("web", { kind: "container", id: "w", parent: "s" }, { version: 7 }),
  box("api", { kind: "container", id: "p", parent: "s" }, { x: 300, version: 7 }),
];
const carrier: El = {
  ...base, id: "carrier", type: "rectangle", width: 1, height: 1, version: 1,
  customData: { [KEY]: { store: { current: CONTEXT, views: { [CONTEXT]: null, s: "container" }, hidden: { s: shop } } } },
};

/** A view whose canvas holds the elements, the deleted ones among them, as Excalidraw does. */
function viewOf(els: El[]): { view: ExcalidrawView; scene: () => El[] } {
  let scene = els;
  const api = {
    getSceneElementsIncludingDeleted: () => scene,
    getSceneElements: () => scene.filter((e) => !e.isDeleted),
    getAppState: () => ({}),
    updateScene: (s: { elements?: readonly El[] }) => {
      if (s.elements) scene = [...s.elements];
    },
  };
  return { view: { excalidrawAPI: api } as unknown as ExcalidrawView, scene: () => scene };
}

const ea = {} as ExcalidrawAutomate; // not used while the drawing has its carrier

const switchTo = (view: ExcalidrawView, layer: string) => new LayerTx(view).switchTo(ea, layer);
const byId = (els: El[]) => new Map(els.map((e) => [e.id, e]));

test("the layer leaving the canvas stays on it deleted, at the version it is kept at", () => {
  const { view, scene } = viewOf([...context, carrier]);
  switchTo(view, "s");
  const els = byId(scene());
  const kept = byId(readStore(scene().filter((e) => !e.isDeleted)).hidden[CONTEXT] as El[]);
  for (const e of context) {
    const gone = els.get(e.id)!;
    assert.equal(gone.isDeleted, true, e.id);
    assert.ok(gone.version! > e.version!, e.id);
    assert.equal(gone.version, kept.get(e.id)!.version, e.id);
  }
  for (const e of shop) assert.equal(els.get(e.id)!.isDeleted ?? false, false, e.id);
  assert.equal(readStore(scene().filter((e) => !e.isDeleted)).current, "s");
});

test("the layer coming back wins over its deleted copies", () => {
  const { view, scene } = viewOf([...context, carrier]);
  switchTo(view, "s");
  const deleted = byId(scene().filter((e) => e.isDeleted));
  switchTo(view, CONTEXT);
  const els = byId(scene());
  for (const e of context) {
    assert.equal(els.get(e.id)!.isDeleted ?? false, false, e.id);
    assert.ok(els.get(e.id)!.version! > deleted.get(e.id)!.version!, e.id);
  }
  for (const e of shop) assert.equal(els.get(e.id)!.isDeleted, true, e.id);
  assert.equal(new Set(scene().map((e) => e.id)).size, scene().length, "no element twice");
});

test("an element of the layer off the canvas is changed where it is kept, not in its deleted copy", () => {
  const { view, scene } = viewOf([...context, carrier]);
  switchTo(view, "s");
  const before = byId(scene()).get("user")!;
  const ltx = new LayerTx(view);
  assert.equal(ltx.get("user")?.id, "user");
  ltx.patch("user", { x: 50 });
  ltx.commit(ea);
  assert.deepEqual(byId(scene()).get("user"), before);
  const kept = byId(readStore(scene().filter((e) => !e.isDeleted)).hidden[CONTEXT] as El[]);
  assert.equal(kept.get("user")!.x, 50);
});

test("an element added again over its deleted copy is in the scene once, past that copy", () => {
  const { view, scene } = viewOf([{ ...context[0], isDeleted: true, version: 9 }, context[1]]);
  const tx = new SceneTx(view);
  tx.add({ ...context[0], version: 4 });
  tx.commit();
  const users = scene().filter((e) => e.id === "user");
  assert.equal(users.length, 1);
  assert.equal(users[0].isDeleted ?? false, false);
  assert.ok(users[0].version! > 9);
});
