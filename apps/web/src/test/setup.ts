declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}

const emptyRects: DOMRect[] = [];
const emptyRectList: DOMRectList = {
  length: 0,
  item: () => null,
  [Symbol.iterator]: () => emptyRects.values(),
};

globalThis.__UI_SDK_STRICT__ = true;

HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = function () {};
Element.prototype.checkVisibility = () => true;
Element.prototype.getClientRects = () => emptyRectList;
document.elementFromPoint = () => null;
document.elementsFromPoint = () => [];

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

document.head.append(
  Object.assign(document.createElement("style"), {
    textContent: "[popover] { display: block !important }",
  }),
);

export const uiSdkStrictEnabled = true;
