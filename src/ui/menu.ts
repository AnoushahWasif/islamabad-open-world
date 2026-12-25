// One small Menu button that holds everything not needed while driving: postcards, trials, time and
// weather, the free camera, the intro and the stats. It closes when the player goes back to the game.

export type Menu = {
  /** where the sections go */
  list: HTMLElement;
  /** adds a plain button; pressing it closes the menu */
  add(text: string, onClick: () => void): HTMLButtonElement;
  close(): void;
};

export function addMenu(app: HTMLElement): Menu {
  const box = document.createElement("details");
  box.className = "menus";
  const summary = document.createElement("summary");
  summary.textContent = "Menu";
  const list = document.createElement("div");
  list.className = "menu-list";
  box.append(summary, list);
  app.append(box);
  const close = () => {
    box.open = false;
  };
  // the summary keeps focus after a click, and Space would then open the menu instead of braking
  summary.addEventListener("click", (e) => {
    if (e.detail > 0) summary.blur(); // 0 is a key press, where focus should stay
  });
  window.addEventListener("pointerdown", (e) => {
    if (e.target instanceof Node && !box.contains(e.target)) close();
  });
  window.addEventListener("keydown", (e) => {
    if (e.code === "Escape") close();
  });
  return {
    list,
    close,
    add(text, onClick) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "menu-button";
      b.textContent = text;
      b.addEventListener("click", () => {
        b.blur();
        close();
        onClick();
      });
      list.append(b);
      return b;
    },
  };
}
