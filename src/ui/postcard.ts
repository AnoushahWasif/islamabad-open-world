// The postcard on screen: drawing the card from the rendered frame, the card panel with share or
// download, and the postcards counter with its list. The card is only ever shared or saved by the
// player; nothing is uploaded.

import type { Placed } from "../game/landmarks.ts";
import { albumLabel, bandHeight, fileName, formatDate, layout, shareMethod, wrap } from "../game/postcard.ts";

const FONT = "system-ui, sans-serif";

/** Draws the card straight away, while the frame just rendered is still in the WebGL canvas (it's
 * cleared once the browser shows it), then encodes the PNG in the background. */
export function drawPostcard(photo: HTMLCanvasElement, landmark: Placed, when: Date): Promise<Blob | undefined> {
  const l = layout(photo.width, photo.height);
  const card = document.createElement("canvas");
  const ctx = card.getContext("2d");
  if (!l || !ctx) return Promise.resolve(undefined);
  ctx.font = `${l.textSize}px ${FONT}`;
  const lines = wrap(landmark.caption, l.width - 2 * l.margin, (s) => ctx.measureText(s).width);
  card.width = l.width; // resizing clears the context's settings, so fonts are set again below
  card.height = l.photoHeight + bandHeight(l, lines.length);
  ctx.drawImage(photo, 0, 0, l.width, l.photoHeight);
  ctx.fillStyle = "#fffdf8";
  ctx.fillRect(0, l.photoHeight, l.width, card.height - l.photoHeight);
  ctx.textBaseline = "top";
  ctx.fillStyle = "#1d2329";
  let y = l.photoHeight + l.margin;
  ctx.font = `600 ${l.titleSize}px ${FONT}`;
  ctx.fillText(landmark.name, l.margin, y);
  y += Math.round(l.titleSize * 1.3);
  ctx.font = `${l.textSize}px ${FONT}`;
  for (const line of lines) {
    ctx.fillText(line, l.margin, y);
    y += l.lineHeight;
  }
  ctx.fillStyle = "#5b6670";
  ctx.fillText(`${formatDate(when)} · Islamabad Open World`, l.margin, y);
  return new Promise((resolve) => card.toBlob((blob) => resolve(blob ?? undefined), "image/png"));
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.addEventListener("click", () => {
    b.blur(); // so the next key press drives instead of pressing the button again
    onClick();
  });
  return b;
}

/** Its own object URL, so a download that starts after the panel closed still works. */
function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export class PostcardPanel {
  private readonly panel = document.createElement("section");
  private readonly image = document.createElement("img");
  private readonly note = document.createElement("p");
  private readonly actions = document.createElement("div");
  private url: string | undefined;
  private readonly onClose: () => void;

  /** `onClose` runs when the player closes a card (not when a new card replaces it). */
  constructor(app: HTMLElement, onClose: () => void = () => undefined) {
    this.onClose = onClose;
    this.panel.className = "postcard";
    this.panel.hidden = true;
    this.note.className = "postcard-note";
    this.actions.className = "postcard-actions";
    this.panel.append(this.image, this.note, this.actions);
    app.append(this.panel);
    window.addEventListener("keydown", (e) => {
      if (e.code === "Escape") this.close();
    });
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  show(blob: Blob, landmark: Placed, persistent: boolean): void {
    this.hide();
    const url = URL.createObjectURL(blob);
    this.url = url;
    const file = new File([blob], fileName(landmark), { type: "image/png" });
    this.panel.setAttribute("aria-label", `Postcard: ${landmark.name}`);
    this.image.src = url;
    this.image.alt = `${landmark.name}: ${landmark.caption}`;
    this.note.textContent = persistent
      ? `New postcard: ${landmark.name}`
      : `New postcard: ${landmark.name}. This browser isn't keeping progress, so it lasts for this visit only.`;
    const save = button("Download", () => download(file));
    const actions: HTMLButtonElement[] = [];
    if (shareMethod(navigator, file) === "share") {
      actions.push(
        button("Share", () => {
          // AbortError is the player closing the share sheet; anything else, save it instead
          navigator.share({ files: [file], title: landmark.name }).catch((err: unknown) => {
            if (!(err instanceof DOMException && err.name === "AbortError")) download(file);
          });
        }),
      );
    }
    actions.push(save, button("Close", () => this.close()));
    this.actions.replaceChildren(...actions);
    this.panel.hidden = false;
  }

  close(): void {
    const was = this.isOpen;
    this.hide();
    if (was) this.onClose();
  }

  private hide(): void {
    this.panel.hidden = true;
    this.image.removeAttribute("src");
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = undefined;
  }
}

/** The "Postcards n of 8" button and the list it opens: which landmarks are taken and which are left. */
export function addAlbum(app: HTMLElement, landmarks: readonly Placed[], taken: { has(id: string): boolean }): { update(): void } {
  const wrapper = document.createElement("details");
  wrapper.className = "album";
  wrapper.name = "menu"; // sections sharing a name open one at a time
  const summary = document.createElement("summary");
  const list = document.createElement("ul");
  wrapper.append(summary, list);
  app.append(wrapper);
  const update = () => {
    summary.textContent = albumLabel(landmarks.filter((l) => taken.has(l.id)).length, landmarks.length);
    list.replaceChildren(
      ...landmarks.map((l) => {
        const item = document.createElement("li");
        const done = taken.has(l.id);
        item.className = done ? "taken" : "";
        item.textContent = done ? `✓ ${l.name}` : `· ${l.name}`;
        return item;
      }),
    );
  };
  update();
  return { update };
}
