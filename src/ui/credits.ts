// OpenStreetMap's licence asks for a visible credit linking to its copyright page.

export function addCredits(parent: HTMLElement): HTMLElement {
  const p = document.createElement("p");
  p.className = "credits";
  p.append("Map data © ");
  const link = document.createElement("a");
  link.href = "https://www.openstreetmap.org/copyright";
  link.textContent = "OpenStreetMap contributors";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  p.append(link, ", ODbL");
  parent.append(p);
  return p;
}
