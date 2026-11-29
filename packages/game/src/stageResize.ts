export type ResizeObserverFactory = new (callback: ResizeObserverCallback) => ResizeObserver;

/** Watches the canvas host itself, including flex size changes that do not resize the window. */
export function watchStageResize(
  host: Element,
  onResize: () => void,
  ObserverType: ResizeObserverFactory = ResizeObserver,
): () => void {
  const observer = new ObserverType(onResize);
  observer.observe(host);
  return () => observer.disconnect();
}
