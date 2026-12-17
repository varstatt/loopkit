import type { ResolvedElement, SchemaElement } from "../types.js";
import { createBadgeElement } from "./badge.js";
import { createCircleElement } from "./circle.js";
import { createRectElement } from "./rect.js";
import { createTextElement } from "./text.js";

export function createElement(
  el: SchemaElement,
  stagger: number,
): { node: SVGElement; resolved: ResolvedElement | null } {
  switch (el.type) {
    case "text":
      return createTextElement(el, stagger);
    case "rect":
      return createRectElement(el, stagger);
    case "circle":
      return createCircleElement(el, stagger);
    case "badge":
      return createBadgeElement(el, stagger);
  }
}
