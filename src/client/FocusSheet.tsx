import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
export const FocusSheet: React.FC<{
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, onClose, children }) => {
  const element = useRef<HTMLElement>(null),
    close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const overlay = element.current?.parentElement;
    const siblings = [...document.body.children]
      .filter((child) => child !== overlay && child instanceof HTMLElement)
      .map((child) => ({
        element: child as HTMLElement,
        inert: (child as HTMLElement).inert,
      }));
    siblings.forEach((item) => {
      item.element.inert = true;
    });
    const focusable = () =>
      [
        ...(element.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
        ) ?? []),
      ].sort((left, right) =>
        left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING
          ? -1
          : 1,
      );
    focusable()[0]?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
      }
      if (event.key === "Tab") {
        const items = focusable(),
          first = items[0],
          last = items.at(-1);
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            !element.current?.contains(document.activeElement))
        ) {
          event.preventDefault();
          last?.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            !element.current?.contains(document.activeElement))
        ) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      siblings.forEach((item) => {
        item.element.inert = item.inert;
      });
      previous?.focus();
    };
  }, []);
  return createPortal(
    <div className="search-overlay">
      <section
        className="search-sheet"
        ref={element}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header>
          <h2>{title}</h2>
          <button type="button" aria-label={`Close ${title}`} onClick={onClose}>
            Close
          </button>
        </header>
        {children}
      </section>
    </div>,
    document.body,
  );
};
