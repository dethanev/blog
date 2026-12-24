// Blog page: puts the books in place, standing on a shelf or lying in a pile.
// One visible book is always open, turned so its cover shows; opening another
// slides the rest over. Only transforms change while the visitor points around.

const TURN = 64; // degrees an open book turns
const GAP = 18; // air on both sides of the open book
const COS = Math.cos((TURN * Math.PI) / 180);
const SIN = Math.sin((TURN * Math.PI) / 180);

// Where a book ends up, measured along the shelf or down the pile.
type Slot = { from: number; to: number; line: number };

export function initShelf() {
  const shelf = document.querySelector<HTMLElement>("[data-shelf]");
  const row = shelf?.firstElementChild as HTMLElement | null | undefined;
  if (!shelf || !row) return;

  const books = Array.from(shelf.querySelectorAll<HTMLElement>("[data-book]"));
  const base = new Map(books.map((book) => [book, Number(book.dataset.book)]));
  const total = books.reduce((sum, book) => sum + base.get(book)!, 0);
  const slots = new Map<HTMLElement, Slot>();
  const standing = window.matchMedia("(min-width: 900px) and (min-height: 36rem)");
  let open: HTMLElement | undefined = books[0];
  let factor = 1;
  let cover = 0;
  let lineHeight = 0;
  let bookHeight = 0;
  shelf.style.setProperty("--open-turn", `-${TURN}deg`);

  const spanOf = (book: HTMLElement, isOpen: boolean) => {
    const width = base.get(book)! * factor;
    return isOpen ? width * COS + cover * SIN + GAP * 2 : width;
  };

  function layout() {
    const visible = books.filter((book) => !book.hidden);
    if (!open || open.hidden) open = visible[0];
    if (!open) return;
    const upright = standing.matches;
    const room = row!.clientWidth;
    const length = visible.reduce((sum, book) => sum + spanOf(book, book === open), 0);
    const closed = visible.reduce((sum, book) => sum + spanOf(book, false), 0);
    // Whether and where lines break must not depend on which book is open, or
    // the shelf would jump under the pointer: every line keeps the same spare room.
    const spare = cover * SIN + GAP * 2;
    const wraps = upright && closed + spare > room + 1;

    slots.clear();
    let at = 0;
    let line = 0;
    let used = 0;
    for (const book of visible) {
      const isOpen = book === open;
      const span = spanOf(book, isOpen);
      const width = spanOf(book, false);
      if (wraps && used > 0 && used + width + spare > room) {
        at = 0;
        used = 0;
        line += 1;
      }
      used += width;
      slots.set(book, { from: at, to: at + span, line });
      // Books turn around the near edge of the spine. Lying down, the cover
      // comes up above that edge; standing, it opens to the right of it.
      const pivot = isOpen ? GAP + (upright ? 0 : cover * SIN) : 0;
      book.style.setProperty("--at", (at + pivot).toFixed(1));
      book.style.setProperty("--line", String(line));
      book.classList.toggle("is-open", isOpen);
      at += span;
    }
    row!.style.setProperty("--lines", String(line + 1));
    row!.style.setProperty("--length", length.toFixed(1));
  }

  function measure() {
    const upright = standing.matches;
    const face = shelf!.querySelector<HTMLElement>(".cover")!;
    cover = upright ? face.offsetWidth : face.offsetHeight;
    // Scale the spines so the whole collection fills one shelf. Spines too thin
    // to read go back to full size and take more lines instead.
    const free = row!.clientWidth - cover * SIN - GAP * 2;
    const fill = free / total;
    factor = !upright ? 0.76 : fill < 0.72 ? 1 : Math.min(1.35, fill);
    books.forEach((book) => book.style.setProperty("--w", (base.get(book)! * factor).toFixed(1)));
    layout();
    bookHeight = books[0].offsetHeight;
    lineHeight = row!.offsetHeight / Number(row!.style.getPropertyValue("--lines"));
  }

  function show(book: HTMLElement | undefined) {
    if (!book || book === open) return;
    open = book;
    layout();
  }

  // In the pile, closing a book higher up pulls the new one up with it, maybe
  // off the screen. Follow it.
  function reveal(book: HTMLElement) {
    const slot = slots.get(book);
    if (standing.matches || !slot) return;
    const root = getComputedStyle(document.documentElement);
    const nav = parseFloat(root.getPropertyValue("--nav-space")) * parseFloat(root.fontSize);
    const top = row!.getBoundingClientRect().top;
    const above = top + slot.from - nav;
    const below = top + slot.to - window.innerHeight;
    const by = above < 0 ? above : Math.min(Math.max(below, 0), above);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (by) window.scrollBy({ top: by, behavior: still ? "instant" : "smooth" });
  }

  // Hit-test where books are going, not where they are mid-slide; otherwise a
  // book passing under a resting pointer would open and start a chain reaction.
  function bookAt(clientX: number, clientY: number) {
    const box = row!.getBoundingClientRect();
    const down = clientY - box.top;
    // Below the board there is nothing to point at.
    if (standing.matches && down % lineHeight > bookHeight) return;
    const [along, line] = standing.matches ? [clientX - box.left, Math.floor(down / lineHeight)] : [down, 0];
    for (const [book, slot] of slots) {
      if (slot.line === line && along >= slot.from && along < slot.to) return book;
    }
  }

  shelf.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") show(bookAt(e.clientX, e.clientY));
  });
  shelf.addEventListener("focusin", (e) => {
    // A press focuses the link too; the click below decides about those.
    const link = e.target as Element;
    const book = link.closest<HTMLElement>("[data-book]");
    if (!book || !link.matches(":focus-visible")) return;
    show(book);
    reveal(book);
  });
  // On touch the first tap takes the book out and the second one opens it.
  shelf.addEventListener("click", (e) => {
    // Keyboard activation reports 0 and already sits on the right link.
    if (e.detail === 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    // The same test as for pointing, so the air beside an open book counts as it.
    const target = (e.target as Element).closest<HTMLElement>("[data-book]");
    const book = bookAt(e.clientX, e.clientY) ?? target;
    if (!book || (book === open && book === target)) return;
    e.preventDefault();
    if (book === open) {
      book.querySelector("a")?.click();
      return;
    }
    show(book);
    reveal(book);
  });

  // The category filter toggles `hidden` on the books.
  new MutationObserver(layout).observe(row, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
  new ResizeObserver(measure).observe(shelf);
  measure();
  shelf.classList.add("is-live");
}
