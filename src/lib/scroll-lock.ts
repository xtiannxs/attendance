const locks = new WeakMap<Document, { count: number; previous: string }>();

/** Drawer-to-dialog handoffs must keep scrolling locked until both release it. */
export function lockPageScroll(page: Document = document) {
  let lock = locks.get(page);
  if (!lock) {
    lock = { count: 0, previous: page.body.style.overflow };
    locks.set(page, lock);
  }
  lock.count++;
  page.body.style.overflow = "hidden";
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lock.count--;
    if (lock.count === 0) {
      page.body.style.overflow = lock.previous;
      locks.delete(page);
    }
  };
}
