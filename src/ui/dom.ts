/**
 * Elements the code looks up in markup it wrote itself (index.html, or a panel it just
 * rendered). One missing is a bug in that markup, so these throw an error that names it,
 * instead of handing back null to fail later as "cannot read properties of null".
 */

/** The element `selector` matches in `root`. */
export function find<E extends Element = HTMLElement>(root: ParentNode, selector: string): E {
  const el = root.querySelector<E>(selector);
  if (!el) throw new Error(`no element matches ${selector}`);
  return el;
}

/** The page's element with this id. */
export function byId<E extends HTMLElement = HTMLElement>(id: string): E {
  const el = document.getElementById(id);
  if (!el) throw new Error(`no element with id ${id}`);
  return el as E;
}

/** A canvas's 2D drawing context. */
export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2D drawing context for this canvas');
  return g;
}
